import { Request, Response } from 'express';
import * as svc from '../services/requisition.service';
import { badRequest } from '../utils/errors';

const idParam = (req: Request) => {
  const n = Number(req.params.id);
  if (!Number.isInteger(n) || n < 1) throw badRequest('รหัสไม่ถูกต้อง');
  return n;
};

export const list = async (req: Request, res: Response) =>
  res.json(await svc.listRequisitions(req, svc.requisitionListQuery.parse(req.query)));

export const detail = async (req: Request, res: Response) =>
  res.json(await svc.getRequisition(req, idParam(req)));

export const create = async (req: Request, res: Response) =>
  res.status(201).json(await svc.createRequisition(req, req.body));

export const review = async (req: Request, res: Response) =>
  res.json(await svc.reviewRequisition(req, idParam(req), req.body));

export const cancel = async (req: Request, res: Response) =>
  res.json(await svc.cancelRequisition(req, idParam(req), req.body));

export const issue = async (req: Request, res: Response) =>
  res.json(await svc.issueRequisition(req, idParam(req), req.body));

