import { Router, Request, Response } from 'express';
import multer from 'multer';
import * as s from '../services/employee.service';
import { asyncHandler, authenticate, requireAnyPermission, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/error';
import { PERMISSIONS as P } from '../config/permissions';
import { badRequest } from '../utils/errors';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) =>
    file.originalname.toLowerCase().endsWith('.xlsx') ? cb(null, true) : cb(badRequest('รองรับเฉพาะไฟล์ .xlsx')),
});

const id = (req: Request) => {
  const n = Number(req.params.id);
  if (!Number.isInteger(n) || n < 1) throw badRequest('รหัสไม่ถูกต้อง');
  return n;
};

export const employeeRouter = Router();
employeeRouter.use(authenticate);
employeeRouter.get('/', requirePermission(P.EMPLOYEE_READ), asyncHandler(async (req, res) => res.json(await s.listEmployees(s.employeeListQuery.parse(req.query)))));
employeeRouter.get('/import/template', requirePermission(P.EMPLOYEE_MANAGE), asyncHandler(async (_req, res) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="employee_import_template.xlsx"');
  res.send(await s.buildTemplate());
}));
employeeRouter.post('/import', requirePermission(P.EMPLOYEE_MANAGE), upload.single('file'), asyncHandler(async (req: Request, res: Response) => {
  if (!req.file) throw badRequest('กรุณาเลือกไฟล์');
  res.json(await s.processImport(req, req.file.buffer, req.file.originalname, req.query.commit === 'true'));
}));
employeeRouter.get('/:id', requirePermission(P.EMPLOYEE_READ), asyncHandler(async (req, res) => res.json(await s.getEmployee(id(req)))));
employeeRouter.post('/', requirePermission(P.EMPLOYEE_MANAGE), validateBody(s.employeeSchema), asyncHandler(async (req, res) => res.status(201).json(await s.createEmployee(req, req.body))));
employeeRouter.put('/:id', requirePermission(P.EMPLOYEE_MANAGE), validateBody(s.employeeSchema), asyncHandler(async (req, res) => res.json(await s.updateEmployee(req, id(req), req.body))));

export const departmentRouter = Router();
departmentRouter.use(authenticate);
departmentRouter.get('/', requireAnyPermission(P.EMPLOYEE_READ, P.USER_MANAGE, P.ASSET_READ), asyncHandler(async (_req, res) => res.json({ items: await s.listDepartments() })));
departmentRouter.post('/', requirePermission(P.EMPLOYEE_MANAGE), validateBody(s.departmentSchema), asyncHandler(async (req, res) => res.status(201).json(await s.createDepartment(req, req.body.name))));

