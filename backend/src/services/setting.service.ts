import { Request } from 'express';
import { z } from 'zod';
import { db } from '../db/knex';
import { conflict, notFound } from '../utils/errors';
import { writeAudit } from '../utils/audit';
import { escapeLike, pageResult, paginationSchema } from '../utils/pagination';
import { getAlertThresholds } from './asset.service';

export const settingsUpdateSchema = z.object({
  companyName: z.string().trim().min(1, 'กรุณากรอกชื่อบริษัท').max(200),
  warrantyDays: z.number().int().min(1).max(365),
  eolDays: z.number().int().min(1).max(730),
});

export const auditLogQuerySchema = paginationSchema.extend({
  entity: z.string().trim().max(60).optional(),
  action: z.string().trim().max(60).optional(),
});

export const departmentUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  isActive: z.boolean().optional(),
});

export async function getSettings() {
  return getAlertThresholds();
}

export async function updateSettings(req: Request, d: z.infer<typeof settingsUpdateSchema>) {
  const entries = [
    { key: 'company_name', value: d.companyName, description: 'ชื่อบริษัทสำหรับหัวรายงานและสติกเกอร์บาร์โค้ด' },
    { key: 'warranty_alert_days', value: String(d.warrantyDays), description: 'จำนวนวันแจ้งเตือนล่วงหน้าก่อนหมดประกัน' },
    { key: 'eol_alert_days', value: String(d.eolDays), description: 'จำนวนวันแจ้งเตือนล่วงหน้าก่อนครบอายุการใช้งาน' },
  ];
  await db.transaction(async (trx) => {
    for (const e of entries) {
      await trx('settings').insert(e).onConflict('key').merge(['value', 'description']);
    }
    await writeAudit(req, { action: 'UPDATE', entity: 'settings', newValues: d }, trx);
  });
  return getAlertThresholds();
}

export async function listAuditLogs(q: z.infer<typeof auditLogQuerySchema>) {
  const qb = db('audit_logs');
  if (q.entity) qb.where('entity', q.entity);
  if (q.action) qb.where('action', q.action);
  if (q.search) {
    const s = `%${escapeLike(q.search)}%`;
    qb.where((b) => b.whereRaw('username LIKE ?', [s]).orWhereRaw('entity_id LIKE ?', [s]).orWhereRaw('action LIKE ?', [s]));
  }
  const [{ total }] = await qb.clone().count({ total: '*' });
  const items = await qb
    .orderBy('id', 'desc')
    .limit(q.pageSize)
    .offset((q.page - 1) * q.pageSize)
    .select('id', 'user_id as userId', 'username', 'action', 'entity', 'entity_id as entityId', 'old_values as oldValues', 'new_values as newValues', 'ip', 'created_at as createdAt');
  return pageResult(items, Number(total), q.page, q.pageSize);
}

export const listAllDepartments = () =>
  db('departments')
    .orderBy('name')
    .select('id', 'name', 'is_active as isActive')
    .then((rows) => rows.map((r: any) => ({ ...r, isActive: !!r.isActive })));

export async function updateDepartment(req: Request, id: number, d: z.infer<typeof departmentUpdateSchema>) {
  const cur = await db('departments').where({ id }).first();
  if (!cur) throw notFound('ไม่พบแผนก');
  if (d.name && (await db('departments').where({ name: d.name }).whereNot({ id }).first())) {
    throw conflict('มีชื่อแผนกนี้อยู่แล้ว');
  }
  const patch: Record<string, unknown> = {};
  if (d.name !== undefined) patch.name = d.name;
  if (d.isActive !== undefined) patch.is_active = d.isActive;
  if (Object.keys(patch).length) {
    await db('departments').where({ id }).update(patch);
    await writeAudit(req, { action: 'UPDATE', entity: 'department', entityId: id, oldValues: cur, newValues: patch });
  }
  const row = await db('departments').where({ id }).first();
  return { id: row.id, name: row.name, isActive: !!row.is_active };
}

