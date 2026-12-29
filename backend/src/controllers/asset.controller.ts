import { Request, Response } from 'express';
import { z } from 'zod';
import * as svc from '../services/asset.service';
import { paginationSchema } from '../utils/pagination';
import { badRequest } from '../utils/errors';

const idParam = (req: Request) => {
  const n = Number(req.params.id);
  if (!Number.isInteger(n) || n < 1) throw badRequest('รหัสไม่ถูกต้อง');
  return n;
};

export const list = async (req: Request, res: Response) =>
  res.json(await svc.listAssets(req, svc.assetListQuery.parse(req.query)));

export const listBorrowable = async (req: Request, res: Response) => {
  const q = paginationSchema.extend({ categoryId: z.coerce.number().int().optional() }).parse(req.query);
  res.json(await svc.listBorrowableAssets(q));
};

export const detail = async (req: Request, res: Response) =>
  res.json(await svc.getAssetDetail(req, idParam(req)));

export const scan = async (req: Request, res: Response) =>
  res.json(await svc.getAssetByBarcode(req, String(req.params.code ?? '')));

export const barcodeLabels = async (req: Request, res: Response) =>
  res.json(await svc.getBarcodeLabels(req.body.assetIds));

export const create = async (req: Request, res: Response) =>
  res.status(201).json(await svc.createAsset(req, req.body));

export const update = async (req: Request, res: Response) =>
  res.json(await svc.updateAsset(req, idParam(req), req.body));

export const assign = async (req: Request, res: Response) =>
  res.json(await svc.assignAsset(req, idParam(req), req.body));

export const returnAsset = async (req: Request, res: Response) =>
  res.json(await svc.returnAsset(req, idParam(req), req.body));

export const changeStatus = async (req: Request, res: Response) =>
  res.json(await svc.changeAssetStatus(req, idParam(req), req.body));

export const dispose = async (req: Request, res: Response) =>
  res.json(await svc.disposeAsset(req, idParam(req), req.body));

export const categories = async (req: Request, res: Response) =>
  res.json({ items: await svc.listCategories(req.query.all === 'true') });

export const createCategory = async (req: Request, res: Response) =>
  res.status(201).json(await svc.createCategory(req, req.body));

export const updateCategory = async (req: Request, res: Response) =>
  res.json(await svc.updateCategory(req, idParam(req), req.body));

export const locations = async (req: Request, res: Response) =>
  res.json({ items: await svc.listLocations(req.query.all === 'true') });

export const createLocation = async (req: Request, res: Response) =>
  res.status(201).json(await svc.createLocation(req, req.body));

export const updateLocation = async (req: Request, res: Response) =>
  res.json(await svc.updateLocation(req, idParam(req), req.body));

