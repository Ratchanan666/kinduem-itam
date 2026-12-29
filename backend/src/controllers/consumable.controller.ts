import { Request, Response } from 'express';
import * as svc from '../services/consumable.service';
import { paginationSchema } from '../utils/pagination';
import { badRequest } from '../utils/errors';

const idParam = (req: Request) => {
  const n = Number(req.params.id);
  if (!Number.isInteger(n) || n < 1) throw badRequest('รหัสไม่ถูกต้อง');
  return n;
};

export const list = async (req: Request, res: Response) =>
  res.json(await svc.listConsumables(svc.consumableListQuery.parse(req.query)));

export const detail = async (req: Request, res: Response) =>
  res.json(await svc.getConsumable(idParam(req)));

export const create = async (req: Request, res: Response) =>
  res.status(201).json(await svc.createConsumable(req, req.body));

export const update = async (req: Request, res: Response) =>
  res.json(await svc.updateConsumable(req, idParam(req), req.body));

export const receive = async (req: Request, res: Response) =>
  res.json(await svc.receiveStock(req, idParam(req), req.body));

export const adjust = async (req: Request, res: Response) =>
  res.json(await svc.adjustStock(req, idParam(req), req.body));

export const transactions = async (req: Request, res: Response) =>
  res.json(await svc.listTransactions(idParam(req), paginationSchema.parse(req.query)));

