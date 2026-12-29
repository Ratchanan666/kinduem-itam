import { Request, Response } from 'express';
import * as svc from '../services/repair.service';
import { badRequest } from '../utils/errors';

const idParam = (req: Request, name = 'id') => {
  const n = Number(req.params[name]);
  if (!Number.isInteger(n) || n < 1) throw badRequest('รหัสไม่ถูกต้อง');
  return n;
};

export const list = async (req: Request, res: Response) =>
  res.json(await svc.listRepairs(req, svc.repairListQuery.parse(req.query)));

export const detail = async (req: Request, res: Response) =>
  res.json(await svc.getRepairDetail(req, idParam(req)));

export const photo = async (req: Request, res: Response) => {
  const p = await svc.getRepairPhoto(req, idParam(req), idParam(req, 'photoId'));
  res.set({ 'Content-Type': p.mimeType, 'Cache-Control': 'private, no-store' }).send(p.data);
};

export const create = async (req: Request, res: Response) =>
  res.status(201).json(await svc.createRepair(req, req.body, ((req.files ?? []) as Express.Multer.File[]).map((f) => f.buffer)));

export const update = async (req: Request, res: Response) =>
  res.json(await svc.updateRepair(req, idParam(req), req.body));

export const vendors = async (req: Request, res: Response) =>
  res.json({ items: await svc.listVendors(req.query.all === 'true') });

export const createVendor = async (req: Request, res: Response) =>
  res.status(201).json(await svc.createVendor(req, req.body));

export const updateVendor = async (req: Request, res: Response) =>
  res.json(await svc.updateVendor(req, idParam(req), req.body));

export const technicians = async (_req: Request, res: Response) =>
  res.json({ items: await svc.listTechnicians() });

