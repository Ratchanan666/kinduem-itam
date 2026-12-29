import { Router } from 'express';
import * as c from '../controllers/consumable.controller';
import * as s from '../services/consumable.service';
import { asyncHandler, authenticate, requireAnyPermission, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/error';
import { PERMISSIONS as P } from '../config/permissions';

const r = Router();
r.use(authenticate);

r.get('/', requirePermission(P.CONSUMABLE_READ), asyncHandler(c.list));
r.get('/:id', requirePermission(P.CONSUMABLE_READ), asyncHandler(c.detail));
r.get('/:id/transactions', requireAnyPermission(P.CONSUMABLE_MANAGE, P.REQUISITION_READ_ALL), asyncHandler(c.transactions));
r.post('/', requirePermission(P.CONSUMABLE_MANAGE), validateBody(s.consumableCreateSchema), asyncHandler(c.create));
r.put('/:id', requirePermission(P.CONSUMABLE_MANAGE), validateBody(s.consumableUpdateSchema), asyncHandler(c.update));
r.post('/:id/receive', requirePermission(P.CONSUMABLE_MANAGE), validateBody(s.receiveStockSchema), asyncHandler(c.receive));
r.post('/:id/adjust', requirePermission(P.CONSUMABLE_MANAGE), validateBody(s.adjustStockSchema), asyncHandler(c.adjust));

export default r;
