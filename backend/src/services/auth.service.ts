import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { db } from '../db/knex';
import { env } from '../config/env';
import { AppError, badRequest, unauthorized } from '../utils/errors';
import { writeAudit } from '../utils/audit';

export const passwordSchema = z
  .string()
  .min(8, 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร')
  .max(72, 'รหัสผ่านยาวเกินไป')
  .regex(/[A-Za-z]/, 'ต้องมีตัวอักษรอย่างน้อย 1 ตัว')
  .regex(/\d/, 'ต้องมีตัวเลขอย่างน้อย 1 ตัว');

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 12);

const signAccess = (userId: number) =>
  jwt.sign({}, env.JWT_ACCESS_SECRET, { subject: String(userId), expiresIn: `${env.ACCESS_TOKEN_MINUTES}m` });

async function issueRefresh(userId: number, ip?: string, ua?: string) {
  const token = crypto.randomBytes(48).toString('hex');
  await db('refresh_tokens').insert({
    user_id: userId,
    token_hash: sha256(token),
    expires_at: new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 86400_000),
    ip: ip ?? null,
    user_agent: ua?.slice(0, 255) ?? null,
  });
  return token;
}

export async function getProfile(userId: number) {
  const u = await db('users as u')
    .join('roles as r', 'r.id', 'u.role_id')
    .leftJoin('employees as e', 'e.id', 'u.employee_id')
    .where('u.id', userId)
    .select('u.id', 'u.username', 'u.must_change_password', 'u.employee_id', 'r.id as role_id', 'r.code as role', 'r.name_th as role_name',
      'e.first_name', 'e.last_name', 'e.employee_code')
    .first();
  if (!u) throw unauthorized();
  const permissions = await db('role_permissions as rp').join('permissions as p', 'p.id', 'rp.permission_id').where('rp.role_id', u.role_id).pluck('p.code');
  return {
    id: u.id,
    username: u.username,
    role: u.role,
    roleName: u.role_name,
    mustChangePassword: !!u.must_change_password,
    employee: u.employee_id ? { id: u.employee_id, code: u.employee_code, firstName: u.first_name, lastName: u.last_name } : null,
    permissions,
  };
}

export async function login(username: string, password: string, ip?: string, ua?: string) {
  const user = await db('users').where({ username }).first();
  // Same generic message for unknown user / wrong password / disabled (no account enumeration)
  const generic = new AppError(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง', 'INVALID_CREDENTIALS');

  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH); // equalise timing
    throw generic;
  }
  if (user.locked_until && new Date(user.locked_until + 'Z') > new Date()) {
    throw new AppError(423, 'บัญชีถูกล็อกชั่วคราวจากการเข้าสู่ระบบผิดหลายครั้ง กรุณาลองใหม่ภายหลัง', 'ACCOUNT_LOCKED');
  }
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) {
    const attempts = user.failed_attempts + 1;
    const lock = attempts >= env.MAX_LOGIN_ATTEMPTS;
    await db('users').where({ id: user.id }).update({
      failed_attempts: lock ? 0 : attempts,
      locked_until: lock ? new Date(Date.now() + env.LOCK_MINUTES * 60_000) : null,
    });
    await writeAudit(null, { action: lock ? 'LOGIN_LOCKED' : 'LOGIN_FAILED', entity: 'user', entityId: user.id, username, userId: user.id });
    throw generic;
  }
  if (!user.is_active) throw generic;

  await db('users').where({ id: user.id }).update({ failed_attempts: 0, locked_until: null, last_login_at: new Date() });
  await writeAudit(null, { action: 'LOGIN', entity: 'user', entityId: user.id, username, userId: user.id });
  return {
    accessToken: signAccess(user.id),
    refreshToken: await issueRefresh(user.id, ip, ua),
    user: await getProfile(user.id),
  };
}

/** Rotates the refresh token. Reuse of a revoked token revokes the whole family (theft signal). */
export async function refresh(token: string, ip?: string, ua?: string) {
  const row = await db('refresh_tokens').where({ token_hash: sha256(token) }).first();
  if (!row) throw unauthorized('เซสชันไม่ถูกต้อง');
  if (row.revoked_at) {
    await db('refresh_tokens').where({ user_id: row.user_id }).whereNull('revoked_at').update({ revoked_at: new Date() });
    throw unauthorized('เซสชันไม่ถูกต้อง');
  }
  if (new Date(row.expires_at + 'Z') < new Date()) throw unauthorized('เซสชันหมดอายุ');
  const user = await db('users').where({ id: row.user_id }).first();
  if (!user?.is_active) throw unauthorized('บัญชีถูกระงับ');

  // Atomic: when the same token is sent twice at once, only one request may exchange it.
  const won = await db('refresh_tokens').where({ id: row.id }).whereNull('revoked_at').update({ revoked_at: new Date() });
  if (!won) throw unauthorized('เซสชันไม่ถูกต้อง');
  return {
    accessToken: signAccess(user.id),
    refreshToken: await issueRefresh(user.id, ip, ua),
    user: await getProfile(user.id),
  };
}

export async function logout(token?: string) {
  if (!token) return;
  await db('refresh_tokens').where({ token_hash: sha256(token) }).whereNull('revoked_at').update({ revoked_at: new Date() });
}

export async function changePassword(userId: number, current: string, next: string) {
  const user = await db('users').where({ id: userId }).first();
  if (!user || !(await bcrypt.compare(current, user.password_hash))) throw badRequest('รหัสผ่านปัจจุบันไม่ถูกต้อง');
  if (current === next) throw badRequest('รหัสผ่านใหม่ต้องแตกต่างจากรหัสผ่านเดิม');
  await db.transaction(async (trx) => {
    await trx('users').where({ id: userId }).update({ password_hash: await bcrypt.hash(next, 12), must_change_password: false });
    // sign out all other sessions
    await trx('refresh_tokens').where({ user_id: userId }).whereNull('revoked_at').update({ revoked_at: new Date() });
    await writeAudit(null, { action: 'CHANGE_PASSWORD', entity: 'user', entityId: userId, userId, username: user.username }, trx);
  });
}

