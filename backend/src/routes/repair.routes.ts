import { Router } from 'express';
import * as c from '../controllers/repair.controller';
import * as s from '../services/repair.service';
import { asyncHandler, authenticate, requireAnyPermission, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/error';
import { PERMISSIONS as P } from '../config/permissions';

const r = Router();
r.use(authenticate);

r.get('/vendors', requireAnyPermission(P.REPAIR_MANAGE, P.REPAIR_READ_ALL, P.SETTING_MANAGE), asyncHandler(c.vendors));
r.post('/vendors', requireAnyPermission(P.REPAIR_MANAGE, P.SETTING_MANAGE), validateBody(s.vendorCreateSchema), asyncHandler(c.createVendor));
r.patch('/vendors/:id', requireAnyPermission(P.REPAIR_MANAGE, P.SETTING_MANAGE), validateBody(s.vendorUpdateSchema), asyncHandler(c.updateVendor));
r.get('/technicians', requirePermission(P.REPAIR_MANAGE), asyncHandler(c.technicians));

r.get('/', requireAnyPermission(P.REPAIR_READ_ALL, P.REPAIR_READ_OWN), asyncHandler(c.list));
r.get('/:id', requireAnyPermission(P.REPAIR_READ_ALL, P.REPAIR_READ_OWN), asyncHandler(c.detail));
r.post('/', requirePermission(P.REPAIR_REPORT), validateBody(s.repairCreateSchema), asyncHandler(c.create));
r.patch('/:id', requirePermission(P.REPAIR_MANAGE), validateBody(s.repairUpdateSchema), asyncHandler(c.update));

export default r;

