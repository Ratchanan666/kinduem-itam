import { Request, Response } from 'express';
import * as svc from '../services/borrow.service';
import { badRequest } from '../utils/errors';

const idParam = (req: Request) => {
  const n = Number(req.params.id);
  if (!Number.isInteger(n) || n < 1) throw badRequest('รหัสไม่ถูกต้อง');
  return n;
};

export const list = async (req: Request, res: Response) =>
  res.json(await svc.listBorrows(req, svc.borrowListQuery.parse(req.query)));

export const detail = async (req: Request, res: Response) =>
  res.json(await svc.getBorrow(req, idParam(req)));

export const create = async (req: Request, res: Response) =>
  res.status(201).json(await svc.createBorrow(req, req.body));

export const review = async (req: Request, res: Response) =>
  res.json(await svc.reviewBorrow(req, idParam(req), req.body));

export const cancel = async (req: Request, res: Response) =>
  res.json(await svc.cancelBorrow(req, idParam(req), req.body));

export const handover = async (req: Request, res: Response) =>
  res.json(await svc.handoverBorrow(req, idParam(req)));

export const returnItems = async (req: Request, res: Response) =>
  res.json(await svc.returnBorrow(req, idParam(req), req.body));

