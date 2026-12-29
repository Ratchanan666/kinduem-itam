import { CookieOptions, Request, Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import * as auth from '../services/auth.service';
import { passwordSchema } from '../services/auth.service';
import { unauthorized } from '../utils/errors';

export const loginSchema = z.object({ username: z.string().trim().min(1, 'กรุณากรอกชื่อผู้ใช้').max(50), password: z.string().min(1, 'กรุณากรอกรหัสผ่าน').max(200) });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1, 'กรุณากรอกรหัสผ่านปัจจุบัน'), newPassword: passwordSchema });

const COOKIE = 'refresh_token';
const cookieOpts = (): CookieOptions => ({
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: 'strict',
  path: '/api/auth',
  maxAge: env.REFRESH_TOKEN_DAYS * 86400_000,
});

export async function login(req: Request, res: Response) {
  const r = await auth.login(req.body.username, req.body.password, req.ip, req.headers['user-agent']);
  res.cookie(COOKIE, r.refreshToken, cookieOpts());
  res.json({ accessToken: r.accessToken, user: r.user });
}

export async function refresh(req: Request, res: Response) {
  const token = req.cookies?.[COOKIE];
  if (!token) throw unauthorized();
  const r = await auth.refresh(token, req.ip, req.headers['user-agent']);
  res.cookie(COOKIE, r.refreshToken, cookieOpts());
  res.json({ accessToken: r.accessToken, user: r.user });
}

export async function logout(req: Request, res: Response) {
  await auth.logout(req.cookies?.[COOKIE]);
  res.clearCookie(COOKIE, { ...cookieOpts(), maxAge: undefined });
  res.status(204).end();
}

export async function me(req: Request, res: Response) {
  res.json({ user: await auth.getProfile(req.user!.id) });
}

export async function changePassword(req: Request, res: Response) {
  await auth.changePassword(req.user!.id, req.body.currentPassword, req.body.newPassword);
  res.clearCookie(COOKIE, { ...cookieOpts(), maxAge: undefined });
  res.json({ message: 'เปลี่ยนรหัสผ่านสำเร็จ กรุณาเข้าสู่ระบบใหม่' });
}

