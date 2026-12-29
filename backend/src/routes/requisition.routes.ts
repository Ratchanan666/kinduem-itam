import { Router } from 'express';
import * as c from '../controllers/requisition.controller';
import * as s from '../services/requisition.service';
import { asyncHandler, authenticate, requireAnyPermission, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/error';
import { PERMISSIONS as P } from '../config/permissions';

const r = Router();
r.use(authenticate);

r.get('/', requireAnyPermission(P.REQUISITION_READ_ALL, P.REQUISITION_READ_OWN), asyncHandler(c.list));
r.get('/:id', requireAnyPermission(P.REQUISITION_READ_ALL, P.REQUISITION_READ_OWN), asyncHandler(c.detail));
r.post('/', requirePermission(P.REQUISITION_REQUEST), validateBody(s.requisitionCreateSchema), asyncHandler(c.create));
r.post('/:id/review', requirePermission(P.REQUISITION_APPROVE), validateBody(s.requisitionReviewSchema), asyncHandler(c.review));
r.post('/:id/cancel', requireAnyPermission(P.REQUISITION_REQUEST, P.REQUISITION_APPROVE), validateBody(s.requisitionCancelSchema), asyncHandler(c.cancel));
r.post('/:id/issue', requirePermission(P.REQUISITION_ISSUE), validateBody(s.requisitionIssueSchema), asyncHandler(c.issue));

export default r;

