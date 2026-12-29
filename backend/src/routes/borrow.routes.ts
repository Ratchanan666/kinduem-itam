import { Router } from 'express';
import * as c from '../controllers/borrow.controller';
import * as s from '../services/borrow.service';
import { asyncHandler, authenticate, requireAnyPermission, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/error';
import { PERMISSIONS as P } from '../config/permissions';

const r = Router();
r.use(authenticate);

r.get('/', requireAnyPermission(P.BORROW_READ_ALL, P.BORROW_READ_OWN), asyncHandler(c.list));
r.get('/:id', requireAnyPermission(P.BORROW_READ_ALL, P.BORROW_READ_OWN), asyncHandler(c.detail));
r.post('/', requirePermission(P.BORROW_REQUEST), validateBody(s.borrowCreateSchema), asyncHandler(c.create));
r.post('/:id/review', requirePermission(P.BORROW_APPROVE), validateBody(s.borrowReviewSchema), asyncHandler(c.review));
r.post('/:id/cancel', requireAnyPermission(P.BORROW_REQUEST, P.BORROW_APPROVE), validateBody(s.borrowCancelSchema), asyncHandler(c.cancel));
r.post('/:id/handover', requirePermission(P.BORROW_HANDOVER), asyncHandler(c.handover));
r.post('/:id/return', requirePermission(P.BORROW_HANDOVER), validateBody(s.borrowReturnSchema), asyncHandler(c.returnItems));

export default r;

