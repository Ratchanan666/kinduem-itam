import { Request, Response } from 'express';
import * as svc from '../services/user.service';
import { badRequest } from '../utils/errors';

const idParam = (req: Request) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw badRequest('รหัสไม่ถูกต้อง');
  return id;
};

export const list = async (req: Request, res: Response) => res.json(await svc.listUsers(svc.userListQuery.parse(req.query)));
export const create = async (req: Request, res: Response) => res.status(201).json(await svc.createUser(req, req.body));
export const update = async (req: Request, res: Response) => res.json(await svc.updateUser(req, idParam(req), req.body));
export const resetPassword = async (req: Request, res: Response) => {
  await svc.resetPassword(req, idParam(req), req.body.newPassword, req.body.mustChangePassword);
  res.json({ message: req.body.mustChangePassword ? 'รีเซ็ตรหัสผ่านสำเร็จ ผู้ใช้ต้องเปลี่ยนรหัสผ่านเมื่อเข้าสู่ระบบครั้งถัดไป' : 'รีเซ็ตรหัสผ่านสำเร็จ' });
};
export const roles = async (_req: Request, res: Response) => res.json({ items: await svc.listRoles() });



