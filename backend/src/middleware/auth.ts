import { NextFunction, Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { db } from '../db/knex';
import { PermissionCode } from '../config/permissions';
import { forbidden, unauthorized } from '../utils/errors';

export interface AuthUser {
  id: number;
  username: string;
  role: string;
  employeeId: number | null;
  permissions: string[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

/** Verifies the JWT, then reloads the user + permissions from DB so that
 *  deactivation or role changes take effect immediately (not at token expiry). */
export const authenticate = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw unauthorized();
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(header.slice(7), env.JWT_ACCESS_SECRET) as jwt.JwtPayload;
  } catch {
    throw unauthorized('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
  }
  const user = await db('users as u')
    .join('roles as r', 'r.id', 'u.role_id')
    .where('u.id', Number(payload.sub))
    .select('u.id', 'u.username', 'u.is_active', 'u.employee_id', 'r.id as role_id', 'r.code as role')
    .first();
  if (!user || !user.is_active) throw unauthorized('บัญชีถูกระงับหรือไม่พบผู้ใช้');
  const perms = await db('role_permissions as rp')
    .join('permissions as p', 'p.id', 'rp.permission_id')
    .where('rp.role_id', user.role_id)
    .pluck('p.code');
  req.user = { id: user.id, username: user.username, role: user.role, employeeId: user.employee_id, permissions: perms };
  next();
});

/** Requires ALL listed permissions. */
export const requirePermission =
  (...codes: PermissionCode[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!codes.every((c) => req.user!.permissions.includes(c))) return next(forbidden());
    next();
  };

/** Requires at least ONE of the listed permissions. */
export const requireAnyPermission =
  (...codes: PermissionCode[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!codes.some((c) => req.user!.permissions.includes(c))) return next(forbidden());
    next();
  };

