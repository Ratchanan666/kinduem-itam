import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { Request } from 'express';
import { db } from '../db/knex';
import { badRequest, conflict, notFound } from '../utils/errors';
import { writeAudit } from '../utils/audit';
import { escapeLike, pageResult, paginationSchema } from '../utils/pagination';
import { passwordSchema } from './auth.service';

export const userListQuery = paginationSchema.extend({
  roleId: z.coerce.number().int().optional(),
  isActive: z.enum(['true', 'false']).optional(),
});
export const createUserSchema = z.object({
  username: z.string().trim().min(3, 'ชื่อผู้ใช้ต้องมีอย่างน้อย 3 ตัวอักษร').max(50).regex(/^[A-Za-z0-9._-]+$/, 'ใช้ได้เฉพาะ A-Z, 0-9, . _ -'),
  password: passwordSchema,
  roleId: z.number().int(),
  employeeId: z.number().int().nullable().optional(),
  mustChangePassword: z.boolean().default(false),
});
export const updateUserSchema = z.object({
  roleId: z.number().int().optional(),
  isActive: z.boolean().optional(),
  employeeId: z.number().int().nullable().optional(),
});
export const resetPasswordSchema = z.object({ newPassword: passwordSchema, mustChangePassword: z.boolean().default(false) });

const baseQuery = () =>
  db('users as u')
    .join('roles as r', 'r.id', 'u.role_id')
    .leftJoin('employees as e', 'e.id', 'u.employee_id')
    .select('u.id', 'u.username', 'u.is_active as isActive', 'u.must_change_password as mustChangePassword', 'u.last_login_at as lastLoginAt',
      'u.created_at as createdAt', 'r.id as roleId', 'r.code as roleCode', 'r.name_th as roleName', 'u.employee_id as employeeId',
      db.raw("CONCAT_WS(' ', e.first_name, e.last_name) as employeeName"), 'e.employee_code as employeeCode');

const normalize = (u: any) => ({ ...u, isActive: !!u.isActive, mustChangePassword: !!u.mustChangePassword });

export async function listUsers(q: z.infer<typeof userListQuery>) {
  const qb = baseQuery();
  if (q.search) {
    const s = `%${escapeLike(q.search)}%`;
    qb.where((b) => b.whereRaw('u.username LIKE ?', [s]).orWhereRaw("CONCAT_WS(' ', e.first_name, e.last_name) LIKE ?", [s]));
  }
  if (q.roleId) qb.where('u.role_id', q.roleId);
  if (q.isActive) qb.where('u.is_active', q.isActive === 'true');
  const [{ total }] = await qb.clone().clearSelect().count({ total: '*' });
  const rows = await qb.orderBy('u.id').limit(q.pageSize).offset((q.page - 1) * q.pageSize);
  return pageResult(rows.map(normalize), Number(total), q.page, q.pageSize);
}

async function activeAdminCountExcluding(trx: typeof db, userId: number) {
  const [{ c }] = await trx('users as u').join('roles as r', 'r.id', 'u.role_id')
    .where('r.code', 'admin').where('u.is_active', true).whereNot('u.id', userId).count({ c: '*' });
  return Number(c);
}

async function assertEmployeeLinkable(trx: typeof db, employeeId: number, exceptUserId?: number) {
  const emp = await trx('employees').where({ id: employeeId }).first();
  if (!emp) throw badRequest('ไม่พบพนักงานที่เลือก');
  if (emp.status === 'resigned') throw badRequest('ไม่สามารถผูกบัญชีกับพนักงานที่ลาออกแล้ว');
  const used = await trx('users').where({ employee_id: employeeId }).modify((q) => exceptUserId && q.whereNot('id', exceptUserId)).first();
  if (used) throw conflict('พนักงานคนนี้มีบัญชีผู้ใช้อยู่แล้ว');
}

export async function createUser(req: Request, d: z.infer<typeof createUserSchema>) {
  const id = await db.transaction(async (trx) => {
    if (!(await trx('roles').where({ id: d.roleId }).first())) throw badRequest('ไม่พบบทบาทที่เลือก');
    if (await trx('users').where({ username: d.username }).first()) throw conflict('ชื่อผู้ใช้นี้ถูกใช้แล้ว');
    if (d.employeeId) await assertEmployeeLinkable(trx as any, d.employeeId);
    const [newId] = await trx('users').insert({
      username: d.username, password_hash: await bcrypt.hash(d.password, 12), role_id: d.roleId,
      employee_id: d.employeeId ?? null, must_change_password: d.mustChangePassword,
    });
    await writeAudit(req, { action: 'CREATE', entity: 'user', entityId: newId, newValues: { username: d.username, roleId: d.roleId, employeeId: d.employeeId ?? null } }, trx);
    return newId;
  });
  return normalize(await baseQuery().where('u.id', id).first());
}

export async function updateUser(req: Request, id: number, d: z.infer<typeof updateUserSchema>) {
  await db.transaction(async (trx) => {
    const cur = await trx('users as u').join('roles as r', 'r.id', 'u.role_id').where('u.id', id).forUpdate()
      .select('u.*', 'r.code as role_code').first();
    if (!cur) throw notFound('ไม่พบผู้ใช้');
    const patch: Record<string, unknown> = {};

    const roleChanging = d.roleId !== undefined && d.roleId !== cur.role_id;
    const deactivating = d.isActive === false && !!cur.is_active;
    if ((roleChanging || deactivating) && id === req.user!.id) throw badRequest('ไม่สามารถเปลี่ยนบทบาทหรือระงับบัญชีของตนเองได้');

    if (roleChanging) {
      const role = await trx('roles').where({ id: d.roleId }).first();
      if (!role) throw badRequest('ไม่พบบทบาทที่เลือก');
      if (cur.role_code === 'admin' && cur.is_active && role.code !== 'admin' && (await activeAdminCountExcluding(trx as any, id)) === 0)
        throw badRequest('ต้องมีผู้ดูแลระบบที่ใช้งานอยู่อย่างน้อย 1 คน');
      patch.role_id = d.roleId;
    }
    if (d.isActive !== undefined) {
      if (deactivating && cur.role_code === 'admin' && (await activeAdminCountExcluding(trx as any, id)) === 0)
        throw badRequest('ต้องมีผู้ดูแลระบบที่ใช้งานอยู่อย่างน้อย 1 คน');
      patch.is_active = d.isActive;
    }
    if (d.employeeId !== undefined) {
      if (d.employeeId !== null) await assertEmployeeLinkable(trx as any, d.employeeId, id);
      patch.employee_id = d.employeeId;
    }
    if (Object.keys(patch).length === 0) return;
    await trx('users').where({ id }).update(patch);
    if (deactivating || roleChanging) await trx('refresh_tokens').where({ user_id: id }).whereNull('revoked_at').update({ revoked_at: new Date() });
    await writeAudit(req, {
      action: 'UPDATE', entity: 'user', entityId: id,
      oldValues: { roleId: cur.role_id, isActive: !!cur.is_active, employeeId: cur.employee_id }, newValues: patch,
    }, trx);
  });
  return normalize(await baseQuery().where('u.id', id).first());
}

export async function resetPassword(req: Request, id: number, newPassword: string, mustChange = false) {
  await db.transaction(async (trx) => {
    if (!(await trx('users').where({ id }).first())) throw notFound('ไม่พบผู้ใช้');
    await trx('users').where({ id }).update({
      password_hash: await bcrypt.hash(newPassword, 12), must_change_password: mustChange, failed_attempts: 0, locked_until: null,
    });
    await trx('refresh_tokens').where({ user_id: id }).whereNull('revoked_at').update({ revoked_at: new Date() });
    await writeAudit(req, { action: 'RESET_PASSWORD', entity: 'user', entityId: id }, trx);
  });
}

export const listRoles = () => db('roles').select('id', 'code', 'name_th as name').orderBy('id');


