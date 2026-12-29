import { RequestHandler, Router } from 'express';
import multer from 'multer';
import * as c from '../controllers/repair.controller';
import * as s from '../services/repair.service';
import { asyncHandler, authenticate, requireAnyPermission, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/error';
import { PERMISSIONS as P } from '../config/permissions';
import { badRequest } from '../utils/errors';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: s.MAX_REPAIR_PHOTOS },
});

/** With photos, the form arrives as multipart and its fields as JSON in "data". Plain JSON still works. */
const readFormData: RequestHandler = (req, _res, next) => {
  if (!req.is('multipart/form-data')) return next();
  try {
    req.body = JSON.parse(req.body.data);
    next();
  } catch {
    next(badRequest('ข้อมูลไม่ถูกต้อง'));
  }
};

const r = Router();
r.use(authenticate);

r.get('/vendors', requireAnyPermission(P.REPAIR_MANAGE, P.REPAIR_READ_ALL, P.SETTING_MANAGE), asyncHandler(c.vendors));
r.post('/vendors', requireAnyPermission(P.REPAIR_MANAGE, P.SETTING_MANAGE), validateBody(s.vendorCreateSchema), asyncHandler(c.createVendor));
r.patch('/vendors/:id', requireAnyPermission(P.REPAIR_MANAGE, P.SETTING_MANAGE), validateBody(s.vendorUpdateSchema), asyncHandler(c.updateVendor));
r.get('/technicians', requirePermission(P.REPAIR_MANAGE), asyncHandler(c.technicians));

r.get('/', requireAnyPermission(P.REPAIR_READ_ALL, P.REPAIR_READ_OWN), asyncHandler(c.list));
r.get('/:id', requireAnyPermission(P.REPAIR_READ_ALL, P.REPAIR_READ_OWN), asyncHandler(c.detail));
r.get('/:id/photos/:photoId', requireAnyPermission(P.REPAIR_READ_ALL, P.REPAIR_READ_OWN), asyncHandler(c.photo));
r.post('/', requirePermission(P.REPAIR_REPORT), upload.array('photos', s.MAX_REPAIR_PHOTOS), readFormData, validateBody(s.repairCreateSchema), asyncHandler(c.create));
r.patch('/:id', requirePermission(P.REPAIR_MANAGE), validateBody(s.repairUpdateSchema), asyncHandler(c.update));

export default r;

