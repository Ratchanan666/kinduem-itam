import { Router } from 'express';
import * as c from '../controllers/analytics.controller';
import * as settingSvc from '../services/setting.service';
import { asyncHandler, authenticate, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/error';
import { PERMISSIONS as P } from '../config/permissions';

export const dashboardRouter = Router();
dashboardRouter.use(authenticate, requirePermission(P.DASHBOARD_VIEW));
dashboardRouter.get('/', asyncHandler(c.dashboard));

export const reportRouter = Router();
reportRouter.use(authenticate, requirePermission(P.REPORT_VIEW));
reportRouter.get('/:type', asyncHandler(c.report));

export const settingRouter = Router();
settingRouter.use(authenticate, requirePermission(P.SETTING_MANAGE));
settingRouter.get('/', asyncHandler(c.getSettings));
settingRouter.put('/', validateBody(settingSvc.settingsUpdateSchema), asyncHandler(c.updateSettings));
settingRouter.get('/audit-logs', asyncHandler(c.auditLogs));
settingRouter.get('/departments', asyncHandler(c.allDepartments));
settingRouter.patch('/departments/:id', validateBody(settingSvc.departmentUpdateSchema), asyncHandler(c.updateDepartment));

