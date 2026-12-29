import { Request } from 'express';
import { z } from 'zod';
import type { Knex } from 'knex';
import { db } from '../db/knex';
import { PERMISSIONS as P } from '../config/permissions';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors';
import { writeAudit } from '../utils/audit';
import { escapeLike, pageResult, paginationSchema } from '../utils/pagination';
import { currentYear } from '../utils/date';
import { nextRunningNo } from '../utils/sequence';

export const REPAIR_STATUSES = ['pending_review', 'in_progress', 'sent_external', 'completed', 'unrepairable'] as const;
export const REPAIR_TYPES = ['in_house', 'external'] as const;
export const REPAIR_URGENCIES = ['low', 'normal', 'high', 'critical'] as const;
export const MAX_REPAIR_PHOTOS = 3;

const optStr = (max: number) =>
  z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));

export const repairListQuery = paginationSchema.extend({
  status: z.enum(REPAIR_STATUSES).optional(),
  repairType: z.enum(REPAIR_TYPES).optional(),
  urgency: z.enum(REPAIR_URGENCIES).optional(),
  assetId: z.coerce.number().int().optional(),
});

export const repairCreateSchema = z.object({
  assetId: z.number().int().positive('กรุณาเลือกอุปกรณ์ที่ต้องการแจ้งซ่อม'),
  reportedByEmployeeId: z.number().int().positive().optional(),
  symptom: z.string().trim().min(1, 'กรุณาระบุอาการเสีย').max(2000),
  urgency: z.enum(REPAIR_URGENCIES).default('normal'),
});

export const repairUpdateSchema = z.object({
  status: z.enum(REPAIR_STATUSES),
  urgency: z.enum(REPAIR_URGENCIES).optional(),
  repairType: z.enum(REPAIR_TYPES).nullable().optional(),
  assignedTo: z.number().int().positive().nullable().optional(),
  vendorId: z.number().int().positive().nullable().optional(),
  cost: z.number().min(0, 'ค่าใช้จ่ายต้องไม่ติดลบ').max(9999999999.99).nullable().optional(),
  resultDetail: optStr(2000),
  progressNote: optStr(1000),
});

export const vendorCreateSchema = z.object({
  name: z.string().trim().min(1, 'กรุณากรอกชื่อร้านหรือบริษัทซ่อม').max(150),
  contact: optStr(150),
});

export const vendorUpdateSchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  contact: optStr(150),
  isActive: z.boolean().optional(),
});

const canReadAll = (req: Request) => !!req.user?.permissions.includes(P.REPAIR_READ_ALL);
const canManage = (req: Request) => !!req.user?.permissions.includes(P.REPAIR_MANAGE);
const canReadCost = (req: Request) => !!req.user?.permissions.includes(P.REPAIR_COST_READ);

const generateRepairNo = (trx: Knex.Transaction) =>
  nextRunningNo(trx, { lock: 'repair', table: 'repair_requests', column: 'repair_no', prefix: `REP-${currentYear()}-` });

const baseRepairSelect = () =>
  db('repair_requests as r')
    .join('assets as a', 'a.id', 'r.asset_id')
    .join('asset_categories as c', 'c.id', 'a.category_id')
    .join('employees as e', 'e.id', 'r.reported_by_employee_id')
    .leftJoin('departments as d', 'd.id', 'e.department_id')
    .leftJoin('users as tech', 'tech.id', 'r.assigned_to')
    .leftJoin('vendors as v', 'v.id', 'r.vendor_id')
    .select(
      'r.id',
      'r.repair_no as repairNo',
      'r.asset_id as assetId',
      'a.asset_code as assetCode',
      'a.name as assetName',
      'a.brand as assetBrand',
      'a.model as assetModel',
      'a.serial_number as serialNumber',
      'a.status as assetStatus',
      'c.name as categoryName',
      'r.reported_by_employee_id as reportedByEmployeeId',
      'e.employee_code as reportedByCode',
      db.raw("CONCAT_WS(' ', e.first_name, e.last_name) as reportedByName"),
      'd.name as departmentName',
      'r.reported_at as reportedAt',
      'r.symptom',
      'r.urgency',
      db.raw('(SELECT COUNT(*) FROM repair_photos p WHERE p.repair_request_id = r.id) as photoCount'),
      'r.repair_type as repairType',
      'r.status',
      'r.assigned_to as assignedTo',
      'tech.username as assignedToName',
      'r.vendor_id as vendorId',
      'v.name as vendorName',
      'v.contact as vendorContact',
      'r.cost',
      'r.completed_at as completedAt',
      'r.result_detail as resultDetail',
      'r.updated_at as updatedAt'
    );

function formatRepair(row: any, showCost: boolean) {
  const out: Record<string, unknown> = { ...row };
  if (showCost) out.cost = row.cost != null ? Number(row.cost) : null;
  else delete out.cost;
  return out;
}

export async function listRepairs(req: Request, q: z.infer<typeof repairListQuery>) {
  const showCost = canReadCost(req);
  const qb = baseRepairSelect();

  if (!canReadAll(req)) {
    if (!req.user?.employeeId) return pageResult([], 0, q.page, q.pageSize);
    qb.where('r.reported_by_employee_id', req.user.employeeId);
  }
  if (q.status) qb.where('r.status', q.status);
  if (q.repairType) qb.where('r.repair_type', q.repairType);
  if (q.urgency) qb.where('r.urgency', q.urgency);
  if (q.assetId) qb.where('r.asset_id', q.assetId);
  if (q.search) {
    const s = `%${escapeLike(q.search)}%`;
    qb.where((b) =>
      b
        .whereRaw('r.repair_no LIKE ?', [s])
        .orWhereRaw('a.asset_code LIKE ?', [s])
        .orWhereRaw('a.name LIKE ?', [s])
        .orWhereRaw("CONCAT_WS(' ', e.first_name, e.last_name) LIKE ?", [s])
        .orWhereRaw('r.symptom LIKE ?', [s])
    );
  }

  const [{ total }] = await qb.clone().clearSelect().count({ total: '*' });
  const rows = await qb.orderBy('r.id', 'desc').limit(q.pageSize).offset((q.page - 1) * q.pageSize);
  return pageResult(rows.map((r: any) => formatRepair(r, showCost)), Number(total), q.page, q.pageSize);
}

function assertCanView(req: Request, reporterEmployeeId: number) {
  if (!canReadAll(req) && reporterEmployeeId !== req.user?.employeeId) {
    throw forbidden('คุณไม่มีสิทธิ์ดูรายการแจ้งซ่อมของผู้อื่น');
  }
}

export async function getRepairPhoto(req: Request, repairId: number, photoId: number): Promise<{ mimeType: string; data: Buffer }> {
  const photo = await db('repair_photos as p')
    .join('repair_requests as r', 'r.id', 'p.repair_request_id')
    .where({ 'p.id': photoId, 'r.id': repairId })
    .select('p.mime_type as mimeType', 'p.data', 'r.reported_by_employee_id as reporterId')
    .first();
  if (!photo) throw notFound('ไม่พบรูปภาพ');
  assertCanView(req, photo.reporterId);
  return photo;
}

/** Reads the real type from the file's first bytes; the name and type sent by the browser are not trusted. */
function imageType(b: Buffer): string | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export async function getRepairDetail(req: Request, id: number) {
  const row = await baseRepairSelect().where('r.id', id).first();
  if (!row) throw notFound('ไม่พบรายการแจ้งซ่อม');
  assertCanView(req, row.reportedByEmployeeId);
  const showCost = canReadCost(req);
  const records = await db('repair_records as rec')
    .leftJoin('users as u', 'u.id', 'rec.recorded_by')
    .where('rec.repair_request_id', id)
    .orderBy('rec.id', 'asc')
    .select('rec.id', 'rec.status', 'rec.detail', 'rec.cost', 'u.username as recordedBy', 'rec.recorded_at as recordedAt');

  return {
    repair: formatRepair(row, showCost),
    photoIds: await db('repair_photos').where({ repair_request_id: id }).orderBy('id').pluck('id'),
    records: records.map((rec: any) => {
      const item: Record<string, unknown> = { ...rec };
      if (showCost) item.cost = rec.cost != null ? Number(rec.cost) : null;
      else delete item.cost;
      return item;
    }),
  };
}

export async function createRepair(req: Request, d: z.infer<typeof repairCreateSchema>, files: Buffer[] = []) {
  const photos = files.map((data) => {
    const mimeType = imageType(data);
    if (!mimeType) throw badRequest('รองรับเฉพาะไฟล์รูป JPG, PNG หรือ WebP');
    return { mime_type: mimeType, data };
  });
  let reporterEmpId = req.user?.employeeId ?? null;
  if (d.reportedByEmployeeId && canManage(req)) reporterEmpId = d.reportedByEmployeeId;
  if (!reporterEmpId) {
    throw badRequest('บัญชีผู้ใช้นี้ยังไม่ได้ผูกกับข้อมูลพนักงาน กรุณาเลือกผู้แจ้งซ่อมหรือผูกบัญชีก่อน');
  }

  const newId = await db.transaction(async (trx) => {
    const asset = await trx('assets').where({ id: d.assetId }).forUpdate().first();
    if (!asset) throw badRequest('ไม่พบข้อมูลทรัพย์สิน');
    if (asset.status === 'retired' || asset.status === 'lost') {
      throw badRequest('ไม่สามารถแจ้งซ่อมทรัพย์สินที่ปลดระวางแล้วหรือสูญหายได้');
    }

    if (!canManage(req) && asset.current_employee_id !== req.user?.employeeId) {
      throw forbidden('พนักงานสามารถแจ้งซ่อมได้เฉพาะอุปกรณ์ที่ตนเองครอบครองอยู่เท่านั้น');
    }

    const emp = await trx('employees').where({ id: reporterEmpId }).first();
    if (!emp) throw badRequest('ไม่พบข้อมูลผู้แจ้งซ่อม');

    const activeRepair = await trx('repair_requests')
      .where({ asset_id: d.assetId })
      .whereIn('status', ['pending_review', 'in_progress', 'sent_external'])
      .first();
    if (activeRepair) {
      throw conflict(`อุปกรณ์นี้มีใบแจ้งซ่อมที่กำลังดำเนินการอยู่แล้ว (${activeRepair.repair_no})`);
    }

    const repairNo = await generateRepairNo(trx);
    const now = new Date();
    const [id] = await trx('repair_requests').insert({
      repair_no: repairNo,
      asset_id: d.assetId,
      reported_by_employee_id: reporterEmpId,
      reported_at: now,
      symptom: d.symptom,
      urgency: d.urgency,
      status: 'pending_review',
    });
    for (const p of photos) await trx('repair_photos').insert({ ...p, repair_request_id: id, created_at: now });

    await trx('repair_records').insert({
      repair_request_id: id,
      status: 'pending_review',
      detail: `แจ้งซ่อม: ${d.symptom}`,
      recorded_by: req.user!.id,
    });

    await writeAudit(req, { action: 'CREATE', entity: 'repair_request', entityId: id, newValues: { repairNo, assetId: d.assetId, symptom: d.symptom, urgency: d.urgency, photos: photos.length } }, trx);
    return id;
  });

  return getRepairDetail(req, newId);
}

export async function updateRepair(req: Request, id: number, d: z.infer<typeof repairUpdateSchema>) {
  const allowCost = canReadCost(req);

  await db.transaction(async (trx) => {
    const cur = await trx('repair_requests').where({ id }).forUpdate().first();
    if (!cur) throw notFound('ไม่พบรายการแจ้งซ่อม');
    if (cur.status === 'completed' || cur.status === 'unrepairable') {
      // Allow Admin/Finance-authorized manager to update cost/note on closed repair? Block reopening status!
      if (d.status !== cur.status) {
        throw badRequest('ใบแจ้งซ่อมที่ปิดงานแล้ว (ซ่อมเสร็จ/ซ่อมไม่ได้) ไม่สามารถย้อนสถานะได้');
      }
    }

    const asset = await trx('assets').where({ id: cur.asset_id }).forUpdate().first();
    const nextType = d.repairType !== undefined ? d.repairType : cur.repair_type;
    const nextVendor = d.vendorId !== undefined ? d.vendorId : cur.vendor_id;

    if (d.status === 'sent_external' || nextType === 'external') {
      if (!nextVendor) throw badRequest('การส่งซ่อมภายนอกต้องระบุร้านหรือบริษัทที่ส่งซ่อม');
    }
    if ((d.status === 'completed' || d.status === 'unrepairable') && !(d.resultDetail ?? cur.result_detail)) {
      throw badRequest('กรุณาระบุรายละเอียดผลการซ่อมก่อนปิดงาน');
    }

    if (nextVendor) {
      const v = await trx('vendors').where({ id: nextVendor }).first();
      if (!v) throw badRequest('ไม่พบร้านหรือบริษัทซ่อมที่เลือก');
    }
    if (d.assignedTo) {
      const u = await trx('users').where({ id: d.assignedTo, is_active: true }).first();
      if (!u) throw badRequest('ไม่พบผู้ดำเนินการที่เลือก');
    }

    const resolvedType =
      d.status === 'sent_external' ? 'external' : nextType ?? (d.status === 'in_progress' ? 'in_house' : null);

    const isFinishing = (d.status === 'completed' || d.status === 'unrepairable') && !cur.completed_at;
    const nextCost = allowCost ? (d.cost !== undefined ? d.cost : cur.cost) : cur.cost;

    const patch: Record<string, unknown> = {
      status: d.status,
      urgency: d.urgency ?? cur.urgency,
      repair_type: resolvedType,
      assigned_to: d.assignedTo ?? cur.assigned_to ?? req.user!.id,
      vendor_id: resolvedType === 'in_house' ? null : nextVendor,
      cost: nextCost,
      result_detail: d.resultDetail !== undefined ? d.resultDetail : cur.result_detail,
      ...(isFinishing ? { completed_at: new Date() } : {}),
    };

    await trx('repair_requests').where({ id }).update(patch);

    // Sync asset operational status
    if (asset && asset.status !== 'retired' && asset.status !== 'lost') {
      if ((d.status === 'in_progress' || d.status === 'sent_external') && asset.status !== 'repairing') {
        await trx('assets').where({ id: asset.id }).update({ status: 'repairing' });
        await trx('asset_status_history').insert({
          asset_id: asset.id,
          from_status: asset.status,
          to_status: 'repairing',
          note: `ดำเนินการซ่อม (${cur.repair_no})`,
          changed_by: req.user!.id,
        });
      } else if (d.status === 'completed' && cur.status !== 'completed') {
        const openAssign = await trx('asset_assignments').where({ asset_id: asset.id }).whereNull('returned_at').first();
        const restored = openAssign ? (openAssign.type === 'borrow' ? 'borrowed' : 'in_use') : 'available';
        if (asset.status !== restored) {
          await trx('assets').where({ id: asset.id }).update({ status: restored });
          await trx('asset_status_history').insert({
            asset_id: asset.id,
            from_status: asset.status,
            to_status: restored,
            note: `ซ่อมเสร็จ (${cur.repair_no})`,
            changed_by: req.user!.id,
          });
        }
      } else if (d.status === 'unrepairable' && cur.status !== 'unrepairable') {
        // Return custody from permanent owner to IT (if permanent) and hold in 'repairing' awaiting formal disposal evaluation (never auto-retire!)
        const openAssign = await trx('asset_assignments').where({ asset_id: asset.id }).whereNull('returned_at').first();
        if (openAssign && openAssign.type === 'permanent') {
          await trx('asset_assignments').where({ id: openAssign.id }).update({ returned_at: new Date() });
          await trx('assets').where({ id: asset.id }).update({ current_employee_id: null, status: 'repairing' });
        } else if (asset.status !== 'repairing') {
          await trx('assets').where({ id: asset.id }).update({ status: 'repairing' });
        }
        await trx('asset_status_history').insert({
          asset_id: asset.id,
          from_status: asset.status,
          to_status: 'repairing',
          note: `ซ่อมไม่ได้ รอประเมินปลดระวาง (${cur.repair_no})`,
          changed_by: req.user!.id,
        });
      }
    }

    await trx('repair_records').insert({
      repair_request_id: id,
      status: d.status,
      detail: d.progressNote ?? d.resultDetail ?? `ปรับสถานะเป็น ${d.status}`,
      cost: allowCost ? (d.cost ?? null) : null,
      recorded_by: req.user!.id,
    });

    await writeAudit(req, { action: 'UPDATE', entity: 'repair_request', entityId: id, oldValues: { status: cur.status, urgency: cur.urgency }, newValues: patch }, trx);
  });

  return getRepairDetail(req, id);
}

// ---------------- Vendors & Technicians ----------------
export const listVendors = (all = false) =>
  db('vendors')
    .modify((q) => !all && q.where({ is_active: true }))
    .select('id', 'name', 'contact', 'is_active as isActive')
    .orderBy('name')
    .then((rows) => rows.map((r: any) => ({ ...r, isActive: !!r.isActive })));

export async function createVendor(req: Request, d: z.infer<typeof vendorCreateSchema>) {
  if (await db('vendors').where({ name: d.name }).first()) throw conflict('มีชื่อร้านหรือบริษัทซ่อมนี้อยู่แล้ว');
  const [id] = await db('vendors').insert({ name: d.name, contact: d.contact, is_active: true });
  await writeAudit(req, { action: 'CREATE', entity: 'vendor', entityId: id, newValues: d });
  return { id, name: d.name, contact: d.contact, isActive: true };
}

export async function updateVendor(req: Request, id: number, d: z.infer<typeof vendorUpdateSchema>) {
  const cur = await db('vendors').where({ id }).first();
  if (!cur) throw notFound('ไม่พบร้านซ่อม');
  if (d.name && (await db('vendors').where({ name: d.name }).whereNot({ id }).first())) {
    throw conflict('มีชื่อร้านหรือบริษัทซ่อมนี้อยู่แล้ว');
  }
  const patch: Record<string, unknown> = {};
  if (d.name !== undefined) patch.name = d.name;
  if (d.contact !== undefined) patch.contact = d.contact;
  if (d.isActive !== undefined) patch.is_active = d.isActive;
  if (Object.keys(patch).length) {
    await db('vendors').where({ id }).update(patch);
    await writeAudit(req, { action: 'UPDATE', entity: 'vendor', entityId: id, oldValues: cur, newValues: patch });
  }
  const row = await db('vendors').where({ id }).first();
  return { id: row.id, name: row.name, contact: row.contact, isActive: !!row.is_active };
}

export const listTechnicians = () =>
  db('users as u')
    .join('roles as r', 'r.id', 'u.role_id')
    .leftJoin('employees as e', 'e.id', 'u.employee_id')
    .where('u.is_active', true)
    .whereIn('r.code', ['admin', 'it_support'])
    .orderBy('u.username')
    .select('u.id', 'u.username', 'r.name_th as roleName', db.raw("NULLIF(TRIM(CONCAT_WS(' ', e.first_name, e.last_name)), '') as employeeName"));

