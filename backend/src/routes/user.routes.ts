import { Router } from 'express';
import * as c from '../controllers/user.controller';
import * as s from '../services/user.service';
import { asyncHandler, authenticate, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/error';
import { PERMISSIONS as P } from '../config/permissions';

const r = Router();
r.use(authenticate, requirePermission(P.USER_MANAGE));
r.get('/roles', asyncHandler(c.roles));
r.get('/', asyncHandler(c.list));
r.post('/', validateBody(s.createUserSchema), asyncHandler(c.create));
r.patch('/:id', validateBody(s.updateUserSchema), asyncHandler(c.update));
r.post('/:id/reset-password', validateBody(s.resetPasswordSchema), asyncHandler(c.resetPassword));
export default r;

