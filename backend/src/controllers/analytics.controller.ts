import { Request, Response } from 'express';
import { getDashboardData } from '../services/dashboard.service';
import { buildReport, renderExcel, renderPdf, REPORT_TYPES, ReportType, reportQuerySchema } from '../services/report.service';
import * as settingSvc from '../services/setting.service';
import { badRequest } from '../utils/errors';

export const dashboard = async (req: Request, res: Response) => {
  res.json(await getDashboardData(req));
};

export const report = async (req: Request, res: Response) => {
  const type = String(req.params.type) as ReportType;
  if (!REPORT_TYPES.includes(type)) throw badRequest('ประเภทรายงานไม่ถูกต้อง');
  const q = reportQuerySchema.parse(req.query);
  const built = await buildReport(req, type, q);

  if (q.format === 'xlsx') {
    const buf = await renderExcel(built);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="kinduem_${type}_report.xlsx"`);
    res.send(buf);
    return;
  }
  if (q.format === 'pdf') {
    const buf = await renderPdf(built);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="kinduem_${type}_report.pdf"`);
    res.send(buf);
    return;
  }
  res.json(built);
};

export const getSettings = async (_req: Request, res: Response) =>
  res.json(await settingSvc.getSettings());

export const updateSettings = async (req: Request, res: Response) =>
  res.json(await settingSvc.updateSettings(req, req.body));

export const auditLogs = async (req: Request, res: Response) =>
  res.json(await settingSvc.listAuditLogs(settingSvc.auditLogQuerySchema.parse(req.query)));

export const allDepartments = async (_req: Request, res: Response) =>
  res.json({ items: await settingSvc.listAllDepartments() });

export const updateDepartment = async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw badRequest('รหัสไม่ถูกต้อง');
  res.json(await settingSvc.updateDepartment(req, id, req.body));
};

