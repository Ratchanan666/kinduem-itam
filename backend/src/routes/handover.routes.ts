import { Router } from 'express';
import * as s from '../services/handover.service';
import { asyncHandler, authenticate, requireAnyPermission } from '../middleware/auth';
import { validateBody } from '../middleware/error';
import { PERMISSIONS as P } from '../config/permissions';
import { badRequest } from '../utils/errors';

const r = Router();
// The service then checks the exact permission for the type of document.
r.use(authenticate, requireAnyPermission(P.ASSET_MANAGE, P.BORROW_HANDOVER));

r.post('/', validateBody(s.handoverIssueSchema), asyncHandler(async (req, res) => res.json(await s.issueHandoverDocument(req, req.body))));
r.get('/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw badRequest('รหัสไม่ถูกต้อง');
  res.json(await s.getHandoverDocument(req, id));
}));

export default r;
