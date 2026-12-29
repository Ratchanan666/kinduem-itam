import { Router } from 'express';
import * as c from '../controllers/asset.controller';
import * as s from '../services/asset.service';
import { asyncHandler, authenticate, requireAnyPermission, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/error';
import { PERMISSIONS as P } from '../config/permissions';

const r = Router();
r.use(authenticate);

// Master data endpoints for categories and locations
r.get('/categories', requireAnyPermission(P.ASSET_READ, P.ASSET_READ_OWN, P.BORROW_REQUEST, P.SETTING_MANAGE), asyncHandler(c.categories));
r.post('/categories', requireAnyPermission(P.ASSET_MANAGE, P.SETTING_MANAGE), validateBody(s.categoryCreateSchema), asyncHandler(c.createCategory));
r.patch('/categories/:id', requireAnyPermission(P.ASSET_MANAGE, P.SETTING_MANAGE), validateBody(s.categoryUpdateSchema), asyncHandler(c.updateCategory));

r.get('/locations', requireAnyPermission(P.ASSET_READ, P.ASSET_READ_OWN, P.SETTING_MANAGE), asyncHandler(c.locations));
r.post('/locations', requireAnyPermission(P.ASSET_MANAGE, P.SETTING_MANAGE), validateBody(s.locationCreateSchema), asyncHandler(c.createLocation));
r.patch('/locations/:id', requireAnyPermission(P.ASSET_MANAGE, P.SETTING_MANAGE), validateBody(s.locationUpdateSchema), asyncHandler(c.updateLocation));

// Borrowable catalog (safe subset for employees requesting a borrow)
r.get('/borrowable', requireAnyPermission(P.BORROW_REQUEST, P.ASSET_READ), asyncHandler(c.listBorrowable));

// Barcode lookup & batch label generation
r.get('/scan/:code', requireAnyPermission(P.BARCODE_MANAGE, P.ASSET_READ, P.ASSET_READ_OWN), asyncHandler(c.scan));
r.post('/barcodes', requirePermission(P.BARCODE_MANAGE), validateBody(s.barcodeBatchSchema), asyncHandler(c.barcodeLabels));

// Core asset CRUD & lifecycle actions
r.get('/', requireAnyPermission(P.ASSET_READ, P.ASSET_READ_OWN), asyncHandler(c.list));
r.get('/:id', requireAnyPermission(P.ASSET_READ, P.ASSET_READ_OWN), asyncHandler(c.detail));
r.post('/', requirePermission(P.ASSET_MANAGE), validateBody(s.assetCreateSchema), asyncHandler(c.create));
r.put('/:id', requirePermission(P.ASSET_MANAGE), validateBody(s.assetUpdateSchema), asyncHandler(c.update));
r.post('/:id/assign', requirePermission(P.ASSET_MANAGE), validateBody(s.assignAssetSchema), asyncHandler(c.assign));
r.post('/:id/return', requirePermission(P.ASSET_MANAGE), validateBody(s.returnAssetSchema), asyncHandler(c.returnAsset));
r.post('/:id/status', requirePermission(P.ASSET_MANAGE), validateBody(s.changeStatusSchema), asyncHandler(c.changeStatus));
r.post('/:id/dispose', requirePermission(P.LIFECYCLE_MANAGE), validateBody(s.disposeAssetSchema), asyncHandler(c.dispose));

export default r;

