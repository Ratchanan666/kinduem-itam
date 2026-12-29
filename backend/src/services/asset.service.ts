import { Request } from 'express';
import { z } from 'zod';
import type { Knex } from 'knex';
import { db } from '../db/knex';
import { PERMISSIONS as P } from '../config/permissions';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors';
import { writeAudit } from '../utils/audit';
import { escapeLike, pageResult, paginationSchema } from '../utils/pagination';
import { currentYear, optionalDate, requiredDate, todayIso } from '../utils/date';
import { nextRunningNo } from '../utils/sequence';

export const ASSET_STATUSES = ['available', 'in_use', 'borrowed', 'repairing', 'retired', 'lost'] as const;
export const DISPOSAL_REASONS = ['end_of_life', 'irreparable', 'not_cost_effective', 'lost', 'other'] as const;

const optStr = (max: number) =>
  z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));

const optDate = optionalDate();

export const assetCreateSchema = z
  .object({
    assetCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9._-]{1,29}$/, 'รหัสทรัพย์สินใช้ได้เฉพาะ A-Z, 0-9, . _ - (2-30 ตัวอักษร)')
      .optional()
      .nullable()
      .or(z.literal(''))
      .transform((v) => (v ? v : null)),
    name: z.string().trim().min(1, 'กรุณากรอกชื่อทรัพย์สิน').max(150),
    categoryId: z.number().int().positive('กรุณาเลือกประเภททรัพย์สิน'),
    brand: optStr(80),
    model: optStr(80),
    serialNumber: optStr(100),
    purchaseDate: optDate,
    purchasePrice: z.number().min(0, 'ราคาซื้อต้องไม่ติดลบ').max(9999999999.99).nullable().optional(),
    warrantyStartDate: optDate,
    warrantyEndDate: optDate,
    usefulLifeMonths: z.number().int().min(1, 'อายุการใช้งานต้องอย่างน้อย 1 เดือน').max(600).nullable().optional(),
    departmentId: z.number().int().positive().nullable().optional().transform((v) => v ?? null),
    locationId: z.number().int().positive().nullable().optional().transform((v) => v ?? null),
    description: optStr(2000),
  })
  .refine(
    (d) => !d.warrantyStartDate || !d.warrantyEndDate || d.warrantyEndDate >= d.warrantyStartDate,
    { message: 'วันหมดประกันต้องไม่ก่อนวันเริ่มประกัน', path: ['warrantyEndDate'] }
  );

export const assetUpdateSchema = assetCreateSchema;

export const assetListQuery = paginationSchema.extend({
  categoryId: z.coerce.number().int().optional(),
  status: z.enum(ASSET_STATUSES).optional(),
  departmentId: z.coerce.number().int().optional(),
  locationId: z.coerce.number().int().optional(),
  lifecycle: z.enum(['near_warranty', 'expired_warranty', 'near_eol', 'past_eol', 'unrepairable']).optional(),
});

export const assignAssetSchema = z.object({
  employeeId: z.number().int().positive('กรุณาเลือกพนักงาน'),
  locationId: z.number().int().positive().nullable().optional(),
  note: optStr(255),
});

export const returnAssetSchema = z.object({
  locationId: z.number().int().positive().nullable().optional(),
  note: optStr(255),
});

export const changeStatusSchema = z.object({
  status: z.enum(['available', 'repairing', 'lost']),
  locationId: z.number().int().positive().nullable().optional(),
  note: z.string().trim().min(1, 'กรุณาระบุหมายเหตุการเปลี่ยนสถานะ').max(255),
});

export const disposeAssetSchema = z.object({
  disposalDate: requiredDate('กรุณาระบุวันที่ปลดระวางให้ถูกต้อง'),
  reason: z.enum(DISPOSAL_REASONS),
  conditionNote: z.string().trim().min(1, 'กรุณาระบุผลการประเมินสภาพอุปกรณ์').max(2000),
});

export const barcodeBatchSchema = z.object({
  assetIds: z.array(z.number().int().positive()).min(1, 'กรุณาเลือกทรัพย์สินอย่างน้อย 1 รายการ').max(200),
});

export const categoryCreateSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,10}$/, 'รหัสหมวดหมู่ต้องเป็น A-Z หรือ 0-9 (2-10 ตัว)'),
  name: z.string().trim().min(1, 'กรุณากรอกชื่อหมวดหมู่').max(100),
});
export const categoryUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  isActive: z.boolean().optional(),
});

export const locationCreateSchema = z.object({
  name: z.string().trim().min(1, 'กรุณากรอกชื่อสถานที่').max(120),
});
export const locationUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  isActive: z.boolean().optional(),
});

export interface AlertThresholds {
  warrantyDays: number;
  eolDays: number;
  companyName: string;
}

export async function getAlertThresholds(trx: Knex | Knex.Transaction = db): Promise<AlertThresholds> {
  const rows = await trx('settings').whereIn('key', ['warranty_alert_days', 'eol_alert_days', 'company_name']);
  const map = new Map<string, string>(rows.map((r: any) => [r.key, r.value]));
  return {
    warrantyDays: Math.max(1, Number(map.get('warranty_alert_days') ?? 30) || 30),
    eolDays: Math.max(1, Number(map.get('eol_alert_days') ?? 90) || 90),
    companyName: map.get('company_name') ?? 'บริษัท กินดื่ม จำกัด (KINDUEM CO., LTD.)',
  };
}

function addMonthsIso(dateStr: string, months: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const targetMonth = m - 1 + months;
  const ny = y + Math.floor(targetMonth / 12);
  const nm = ((targetMonth % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  const dt = new Date(Date.UTC(ny, nm, Math.min(d, maxDay)));
  return dt.toISOString().slice(0, 10);
}

function daysFromToday(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const todayStr = todayIso();
  const t0 = Date.parse(`${todayStr}T00:00:00Z`);
  const t1 = Date.parse(`${dateStr}T00:00:00Z`);
  return Math.round((t1 - t0) / 86_400_000);
}

export const canReadPrice = (req: Request) => !!req.user?.permissions.includes(P.ASSET_PRICE_READ);
export const canReadAllAssets = (req: Request) => !!req.user?.permissions.includes(P.ASSET_READ);

export function formatAssetRow(row: any, showPrice: boolean, thresholds: AlertThresholds) {
  const endOfLifeDate =
    row.purchaseDate && row.usefulLifeMonths ? addMonthsIso(row.purchaseDate, Number(row.usefulLifeMonths)) : null;
  const warrantyDaysLeft = daysFromToday(row.warrantyEndDate ?? null);
  const lifeDaysLeft = daysFromToday(endOfLifeDate);

  let warrantyState: 'none' | 'ok' | 'expiring_soon' | 'expired' = 'none';
  if (warrantyDaysLeft !== null) {
    if (warrantyDaysLeft < 0) warrantyState = 'expired';
    else if (warrantyDaysLeft <= thresholds.warrantyDays) warrantyState = 'expiring_soon';
    else warrantyState = 'ok';
  }

  let lifecycleState: 'none' | 'ok' | 'nearing_eol' | 'past_eol' = 'none';
  if (lifeDaysLeft !== null) {
    if (lifeDaysLeft < 0) lifecycleState = 'past_eol';
    else if (lifeDaysLeft <= thresholds.eolDays) lifecycleState = 'nearing_eol';
    else lifecycleState = 'ok';
  }

  const out: Record<string, unknown> = {
    id: row.id,
    assetCode: row.assetCode,
    barcode: row.assetCode,
    name: row.name,
    categoryId: row.categoryId,
    categoryCode: row.categoryCode,
    categoryName: row.categoryName,
    brand: row.brand,
    model: row.model,
    serialNumber: row.serialNumber,
    purchaseDate: row.purchaseDate,
    warrantyStartDate: row.warrantyStartDate,
    warrantyEndDate: row.warrantyEndDate,
    usefulLifeMonths: row.usefulLifeMonths,
    endOfLifeDate,
    warrantyDaysLeft,
    warrantyState,
    lifeDaysLeft,
    lifecycleState,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    locationId: row.locationId,
    locationName: row.locationName,
    currentEmployeeId: row.currentEmployeeId,
    currentEmployeeCode: row.currentEmployeeCode,
    currentEmployeeName: row.currentEmployeeName || null,
    status: row.status,
    description: row.description,
    hasUnrepairableRecord: !!row.hasUnrepairableRecord,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
  if (showPrice) {
    out.purchasePrice = row.purchasePrice != null ? Number(row.purchasePrice) : null;
  }
  return out;
}

const baseAssetSelect = (trx: Knex | Knex.Transaction = db) =>
  trx('assets as a')
    .join('asset_categories as c', 'c.id', 'a.category_id')
    .leftJoin('departments as d', 'd.id', 'a.department_id')
    .leftJoin('locations as l', 'l.id', 'a.location_id')
    .leftJoin('employees as e', 'e.id', 'a.current_employee_id')
    .select(
      'a.id',
      'a.asset_code as assetCode',
      'a.name',
      'a.category_id as categoryId',
      'c.code as categoryCode',
      'c.name as categoryName',
      'a.brand',
      'a.model',
      'a.serial_number as serialNumber',
      'a.purchase_date as purchaseDate',
      'a.purchase_price as purchasePrice',
      'a.warranty_start_date as warrantyStartDate',
      'a.warranty_end_date as warrantyEndDate',
      'a.useful_life_months as usefulLifeMonths',
      'a.department_id as departmentId',
      'd.name as departmentName',
      'a.location_id as locationId',
      'l.name as locationName',
      'a.current_employee_id as currentEmployeeId',
      'e.employee_code as currentEmployeeCode',
      trx.raw("NULLIF(TRIM(CONCAT_WS(' ', e.first_name, e.last_name)), '') as currentEmployeeName"),
      'a.status',
      'a.description',
      trx.raw('EXISTS(SELECT 1 FROM repair_requests rr WHERE rr.asset_id = a.id AND rr.status = ?) as hasUnrepairableRecord', ['unrepairable']),
      'a.created_at as createdAt',
      'a.updated_at as updatedAt'
    );

async function validateForeignRefs(
  trx: Knex | Knex.Transaction,
  refs: { categoryId?: number; departmentId?: number | null; locationId?: number | null }
) {
  if (refs.categoryId !== undefined) {
    const cat = await trx('asset_categories').where({ id: refs.categoryId, is_active: true }).first();
    if (!cat) throw badRequest('ไม่พบประเภททรัพย์สินที่เลือก');
  }
  if (refs.departmentId) {
    const dept = await trx('departments').where({ id: refs.departmentId, is_active: true }).first();
    if (!dept) throw badRequest('ไม่พบแผนกที่เลือก');
  }
  if (refs.locationId) {
    const loc = await trx('locations').where({ id: refs.locationId, is_active: true }).first();
    if (!loc) throw badRequest('ไม่พบสถานที่ตั้งที่เลือก');
  }
}

async function generateUniqueAssetCode(trx: Knex.Transaction, categoryId: number): Promise<string> {
  // Lock category row to serialize sequence generation per category
  const cat = await trx('asset_categories').where({ id: categoryId }).forUpdate().first();
  if (!cat) throw badRequest('ไม่พบประเภททรัพย์สิน');
  return nextRunningNo(trx, { lock: 'asset', table: 'assets', column: 'asset_code', prefix: `${cat.code}-${currentYear()}-` });
}

export async function listAssets(req: Request, q: z.infer<typeof assetListQuery>) {
  const thresholds = await getAlertThresholds();
  const showPrice = canReadPrice(req);
  const qb = baseAssetSelect();

  if (!canReadAllAssets(req)) {
    if (!req.user?.employeeId) return pageResult([], 0, q.page, q.pageSize);
    qb.where('a.current_employee_id', req.user.employeeId);
  }

  if (q.search) {
    const s = `%${escapeLike(q.search)}%`;
    qb.where((b) =>
      b
        .whereRaw('a.asset_code LIKE ?', [s])
        .orWhereRaw('a.name LIKE ?', [s])
        .orWhereRaw('a.brand LIKE ?', [s])
        .orWhereRaw('a.model LIKE ?', [s])
        .orWhereRaw('a.serial_number LIKE ?', [s])
        .orWhereRaw("CONCAT_WS(' ', e.first_name, e.last_name) LIKE ?", [s])
    );
  }
  if (q.categoryId) qb.where('a.category_id', q.categoryId);
  if (q.status) qb.where('a.status', q.status);
  if (q.departmentId) qb.where('a.department_id', q.departmentId);
  if (q.locationId) qb.where('a.location_id', q.locationId);

  if (q.lifecycle) {
    const today = todayIso();
    qb.whereNot('a.status', 'retired');
    if (q.lifecycle === 'near_warranty') {
      qb.whereNotNull('a.warranty_end_date').whereRaw(
        'a.warranty_end_date BETWEEN ? AND DATE_ADD(?, INTERVAL ? DAY)',
        [today, today, thresholds.warrantyDays]
      );
    } else if (q.lifecycle === 'expired_warranty') {
      qb.whereNotNull('a.warranty_end_date').where('a.warranty_end_date', '<', today);
    } else if (q.lifecycle === 'near_eol') {
      qb.whereNotNull('a.purchase_date')
        .whereNotNull('a.useful_life_months')
        .whereRaw(
          'DATE_ADD(a.purchase_date, INTERVAL a.useful_life_months MONTH) BETWEEN ? AND DATE_ADD(?, INTERVAL ? DAY)',
          [today, today, thresholds.eolDays]
        );
    } else if (q.lifecycle === 'past_eol') {
      qb.whereNotNull('a.purchase_date')
        .whereNotNull('a.useful_life_months')
        .whereRaw('DATE_ADD(a.purchase_date, INTERVAL a.useful_life_months MONTH) < ?', [today]);
    } else if (q.lifecycle === 'unrepairable') {
      qb.whereExists(function () {
        this.select(db.raw('1')).from('repair_requests as rr').whereRaw('rr.asset_id = a.id').where('rr.status', 'unrepairable');
      });
    }
  }

  const [{ total }] = await qb.clone().clearSelect().count({ total: '*' });
  const rows = await qb.orderBy('a.id', 'desc').limit(q.pageSize).offset((q.page - 1) * q.pageSize);
  return pageResult(
    rows.map((r: any) => formatAssetRow(r, showPrice, thresholds)),
    Number(total),
    q.page,
    q.pageSize
  );
}

export async function listBorrowableAssets(q: z.infer<typeof paginationSchema> & { categoryId?: number }) {
  const qb = db('assets as a')
    .join('asset_categories as c', 'c.id', 'a.category_id')
    .leftJoin('locations as l', 'l.id', 'a.location_id')
    .where('a.status', 'available')
    .select(
      'a.id',
      'a.asset_code as assetCode',
      'a.name',
      'a.category_id as categoryId',
      'c.name as categoryName',
      'a.brand',
      'a.model',
      'l.name as locationName'
    );
  if (q.search) {
    const s = `%${escapeLike(q.search)}%`;
    qb.where((b) => b.whereRaw('a.asset_code LIKE ?', [s]).orWhereRaw('a.name LIKE ?', [s]).orWhereRaw('a.brand LIKE ?', [s]).orWhereRaw('a.model LIKE ?', [s]));
  }
  if (q.categoryId) qb.where('a.category_id', q.categoryId);
  const [{ total }] = await qb.clone().clearSelect().count({ total: '*' });
  const items = await qb.orderBy('a.asset_code').limit(q.pageSize).offset((q.page - 1) * q.pageSize);
  return pageResult(items, Number(total), q.page, q.pageSize);
}

function assertCanViewAsset(req: Request, row: any) {
  if (canReadAllAssets(req) || req.user?.permissions.includes(P.BARCODE_MANAGE)) return;
  if (req.user?.permissions.includes(P.ASSET_READ_OWN) && req.user.employeeId && row.currentEmployeeId === req.user.employeeId) {
    return;
  }
  throw forbidden('คุณไม่มีสิทธิ์เข้าถึงข้อมูลทรัพย์สินรายการนี้');
}

export async function getAssetDetail(req: Request, id: number) {
  const row = await baseAssetSelect().where('a.id', id).first();
  if (!row) throw notFound('ไม่พบข้อมูลทรัพย์สิน');
  assertCanViewAsset(req, row);
  const thresholds = await getAlertThresholds();
  const showPrice = canReadPrice(req);
  const showRepairCost = !!req.user?.permissions.includes(P.REPAIR_COST_READ);

  const [assignments, statusHistory, repairs, disposal] = await Promise.all([
    db('asset_assignments as aa')
      .join('employees as e', 'e.id', 'aa.employee_id')
      .leftJoin('users as u', 'u.id', 'aa.assigned_by')
      .where('aa.asset_id', id)
      .orderBy('aa.id', 'desc')
      .select(
        'aa.id',
        'aa.type',
        'aa.employee_id as employeeId',
        'e.employee_code as employeeCode',
        db.raw("CONCAT_WS(' ', e.first_name, e.last_name) as employeeName"),
        'aa.assigned_at as assignedAt',
        'aa.returned_at as returnedAt',
        'u.username as assignedBy',
        'aa.note'
      ),
    db('asset_status_history as h')
      .leftJoin('users as u', 'u.id', 'h.changed_by')
      .where('h.asset_id', id)
      .orderBy('h.id', 'desc')
      .select('h.id', 'h.from_status as fromStatus', 'h.to_status as toStatus', 'h.note', 'u.username as changedBy', 'h.changed_at as changedAt'),
    db('repair_requests as r')
      .join('employees as e', 'e.id', 'r.reported_by_employee_id')
      .leftJoin('vendors as v', 'v.id', 'r.vendor_id')
      .where('r.asset_id', id)
      .orderBy('r.id', 'desc')
      .select(
        'r.id',
        'r.repair_no as repairNo',
        'r.reported_at as reportedAt',
        db.raw("CONCAT_WS(' ', e.first_name, e.last_name) as reportedByName"),
        'r.symptom',
        'r.repair_type as repairType',
        'r.status',
        'v.name as vendorName',
        'r.cost',
        'r.completed_at as completedAt',
        'r.result_detail as resultDetail'
      ),
    db('asset_disposals as ad')
      .leftJoin('users as u', 'u.id', 'ad.approved_by')
      .where('ad.asset_id', id)
      .select('ad.id', 'ad.disposal_date as disposalDate', 'ad.reason', 'ad.condition_note as conditionNote', 'u.username as approvedBy', 'ad.created_at as createdAt')
      .first(),
  ]);

  const formattedRepairs = repairs.map((r: any) => {
    const item: Record<string, unknown> = { ...r };
    if (showRepairCost) item.cost = r.cost != null ? Number(r.cost) : null;
    else delete item.cost;
    return item;
  });

  return {
    asset: formatAssetRow(row, showPrice, thresholds),
    companyName: thresholds.companyName,
    assignments,
    statusHistory,
    repairs: formattedRepairs,
    disposal: disposal ?? null,
  };
}

export async function getAssetByBarcode(req: Request, rawCode: string) {
  const code = rawCode.trim().toUpperCase();
  if (!code) throw badRequest('กรุณาระบุรหัสบาร์โค้ด');
  const row = await baseAssetSelect().where('a.asset_code', code).first();
  if (!row) throw notFound(`ไม่พบทรัพย์สินรหัส "${code}"`);
  assertCanViewAsset(req, row);
  const thresholds = await getAlertThresholds();
  return {
    asset: formatAssetRow(row, canReadPrice(req), thresholds),
    companyName: thresholds.companyName,
  };
}

export async function getBarcodeLabels(assetIds: number[]) {
  const thresholds = await getAlertThresholds();
  const rows = await db('assets as a')
    .join('asset_categories as c', 'c.id', 'a.category_id')
    .leftJoin('departments as d', 'd.id', 'a.department_id')
    .leftJoin('locations as l', 'l.id', 'a.location_id')
    .whereIn('a.id', assetIds)
    .orderBy('a.asset_code')
    .select(
      'a.id',
      'a.asset_code as assetCode',
      'a.name',
      'c.name as categoryName',
      'a.serial_number as serialNumber',
      'd.name as departmentName',
      'l.name as locationName'
    );
  return { companyName: thresholds.companyName, items: rows };
}

export async function createAsset(req: Request, d: z.infer<typeof assetCreateSchema>) {
  const allowPrice = canReadPrice(req);
  const newId = await db.transaction(async (trx) => {
    await validateForeignRefs(trx, d);
    const assetCode = d.assetCode ?? (await generateUniqueAssetCode(trx, d.categoryId));

    if (await trx('assets').where({ asset_code: assetCode }).first()) {
      throw conflict(`รหัสทรัพย์สิน "${assetCode}" มีอยู่ในระบบแล้ว`);
    }
    if (d.serialNumber && (await trx('assets').where({ serial_number: d.serialNumber }).first())) {
      throw conflict(`Serial Number "${d.serialNumber}" ซ้ำกับทรัพย์สินอื่นในระบบ`);
    }

    const price = allowPrice ? (d.purchasePrice ?? null) : null;
    const [id] = await trx('assets').insert({
      asset_code: assetCode,
      name: d.name,
      category_id: d.categoryId,
      brand: d.brand,
      model: d.model,
      serial_number: d.serialNumber,
      purchase_date: d.purchaseDate,
      purchase_price: price,
      warranty_start_date: d.warrantyStartDate,
      warranty_end_date: d.warrantyEndDate,
      useful_life_months: d.usefulLifeMonths ?? null,
      department_id: d.departmentId,
      location_id: d.locationId,
      status: 'available',
      description: d.description,
    });

    await trx('asset_status_history').insert({
      asset_id: id,
      from_status: null,
      to_status: 'available',
      note: 'รับทรัพย์สินเข้าระบบ',
      changed_by: req.user!.id,
    });

    await writeAudit(req, { action: 'CREATE', entity: 'asset', entityId: id, newValues: { ...d, assetCode, purchasePrice: price } }, trx);
    return id;
  });

  const row = await baseAssetSelect().where('a.id', newId).first();
  return formatAssetRow(row, allowPrice, await getAlertThresholds());
}

export async function updateAsset(req: Request, id: number, d: z.infer<typeof assetUpdateSchema>) {
  const allowPrice = canReadPrice(req);
  await db.transaction(async (trx) => {
    const cur = await trx('assets').where({ id }).forUpdate().first();
    if (!cur) throw notFound('ไม่พบทรัพย์สิน');
    if (cur.status === 'retired') throw badRequest('ไม่สามารถแก้ไขข้อมูลทรัพย์สินที่ปลดระวางแล้ว');

    // Only check references that change: an asset may keep a category/department/location that was deactivated later.
    await validateForeignRefs(trx, {
      categoryId: d.categoryId !== cur.category_id ? d.categoryId : undefined,
      departmentId: d.departmentId !== cur.department_id ? d.departmentId : null,
      locationId: d.locationId !== cur.location_id ? d.locationId : null,
    });
    const nextCode = d.assetCode ?? cur.asset_code;
    if (nextCode !== cur.asset_code && (await trx('assets').where({ asset_code: nextCode }).whereNot({ id }).first())) {
      throw conflict(`รหัสทรัพย์สิน "${nextCode}" มีอยู่ในระบบแล้ว`);
    }
    if (d.serialNumber && (await trx('assets').where({ serial_number: d.serialNumber }).whereNot({ id }).first())) {
      throw conflict(`Serial Number "${d.serialNumber}" ซ้ำกับทรัพย์สินอื่นในระบบ`);
    }

    const patch: Record<string, unknown> = {
      asset_code: nextCode,
      name: d.name,
      category_id: d.categoryId,
      brand: d.brand,
      model: d.model,
      serial_number: d.serialNumber,
      purchase_date: d.purchaseDate,
      warranty_start_date: d.warrantyStartDate,
      warranty_end_date: d.warrantyEndDate,
      useful_life_months: d.usefulLifeMonths ?? null,
      department_id: d.departmentId,
      location_id: d.locationId,
      description: d.description,
    };
    if (allowPrice && d.purchasePrice !== undefined) {
      patch.purchase_price = d.purchasePrice;
    }

    await trx('assets').where({ id }).update(patch);
    await writeAudit(req, { action: 'UPDATE', entity: 'asset', entityId: id, oldValues: cur, newValues: patch }, trx);
  });

  const row = await baseAssetSelect().where('a.id', id).first();
  return formatAssetRow(row, allowPrice, await getAlertThresholds());
}

export async function assignAsset(req: Request, id: number, d: z.infer<typeof assignAssetSchema>) {
  await db.transaction(async (trx) => {
    const asset = await trx('assets').where({ id }).forUpdate().first();
    if (!asset) throw notFound('ไม่พบทรัพย์สิน');
    if (asset.status !== 'available') {
      throw badRequest('มอบหมายได้เฉพาะทรัพย์สินที่มีสถานะ "พร้อมใช้งาน" เท่านั้น');
    }
    const emp = await trx('employees').where({ id: d.employeeId }).first();
    if (!emp) throw badRequest('ไม่พบพนักงานที่เลือก');
    if (emp.status !== 'active') throw badRequest('สามารถมอบหมายทรัพย์สินให้เฉพาะพนักงานที่ปฏิบัติงานอยู่เท่านั้น');
    if (d.locationId) await validateForeignRefs(trx, { locationId: d.locationId });

    await trx('asset_assignments').insert({
      asset_id: id,
      employee_id: emp.id,
      type: 'permanent',
      assigned_at: new Date(),
      assigned_by: req.user!.id,
      note: d.note,
    });

    const assetPatch: Record<string, unknown> = {
      current_employee_id: emp.id,
      status: 'in_use',
    };
    if (emp.department_id) assetPatch.department_id = emp.department_id;
    if (d.locationId !== undefined) assetPatch.location_id = d.locationId;

    await trx('assets').where({ id }).update(assetPatch);
    await trx('asset_status_history').insert({
      asset_id: id,
      from_status: asset.status,
      to_status: 'in_use',
      note: d.note ?? `มอบหมายให้ ${emp.employee_code}`,
      changed_by: req.user!.id,
    });
    await writeAudit(req, { action: 'ASSIGN', entity: 'asset', entityId: id, newValues: { employeeId: emp.id, note: d.note } }, trx);
  });
  return getAssetDetail(req, id);
}

export async function returnAsset(req: Request, id: number, d: z.infer<typeof returnAssetSchema>) {
  await db.transaction(async (trx) => {
    const asset = await trx('assets').where({ id }).forUpdate().first();
    if (!asset) throw notFound('ไม่พบทรัพย์สิน');
    const open = await trx('asset_assignments').where({ asset_id: id }).whereNull('returned_at').forUpdate().first();
    if (!open) throw badRequest('ทรัพย์สินนี้ไม่ได้อยู่ในความครอบครองของพนักงาน');
    if (open.type === 'borrow') {
      throw badRequest('ทรัพย์สินนี้อยู่ระหว่างการยืม กรุณาทำรายการรับคืนที่เมนู "คำขอยืมอุปกรณ์"');
    }
    if (d.locationId) await validateForeignRefs(trx, { locationId: d.locationId });

    await trx('asset_assignments').where({ id: open.id }).update({ returned_at: new Date() });
    const nextStatus = asset.status === 'repairing' ? 'repairing' : 'available';
    const patch: Record<string, unknown> = { current_employee_id: null, status: nextStatus };
    if (d.locationId !== undefined) patch.location_id = d.locationId;

    await trx('assets').where({ id }).update(patch);
    await trx('asset_status_history').insert({
      asset_id: id,
      from_status: asset.status,
      to_status: nextStatus,
      note: d.note ?? 'รับคืนทรัพย์สินจากพนักงาน',
      changed_by: req.user!.id,
    });
    await writeAudit(req, { action: 'RETURN', entity: 'asset', entityId: id, oldValues: { employeeId: open.employee_id }, newValues: patch }, trx);
  });
  return getAssetDetail(req, id);
}

export async function changeAssetStatus(req: Request, id: number, d: z.infer<typeof changeStatusSchema>) {
  await db.transaction(async (trx) => {
    const asset = await trx('assets').where({ id }).forUpdate().first();
    if (!asset) throw notFound('ไม่พบทรัพย์สิน');
    if (asset.status === 'retired') throw badRequest('ไม่สามารถเปลี่ยนสถานะทรัพย์สินที่ปลดระวางแล้ว');
    if (asset.current_employee_id && d.status === 'available') {
      throw badRequest('ทรัพย์สินยังมีผู้ครอบครองอยู่ กรุณารับคืนก่อนเปลี่ยนเป็นพร้อมใช้งาน');
    }
    if (asset.status === 'borrowed') {
      throw badRequest('ทรัพย์สินอยู่ระหว่างการยืม กรุณารับคืนผ่านเมนูยืม–คืนก่อน');
    }
    if (d.status !== 'repairing' && d.status !== asset.status) {
      const openRepair = await trx('repair_requests')
        .where({ asset_id: id })
        .whereIn('status', ['pending_review', 'in_progress', 'sent_external'])
        .first();
      if (openRepair) throw conflict(`ทรัพย์สินมีใบแจ้งซ่อมที่ยังไม่ปิดงาน (${openRepair.repair_no}) กรุณาบันทึกผลการซ่อมก่อนเปลี่ยนสถานะ`);
    }
    if (d.locationId) await validateForeignRefs(trx, { locationId: d.locationId });

    // If marked lost while held permanently, close the permanent assignment
    if (d.status === 'lost' && asset.current_employee_id) {
      await trx('asset_assignments').where({ asset_id: id }).whereNull('returned_at').update({ returned_at: new Date() });
    }

    const patch: Record<string, unknown> = {
      status: d.status,
      ...(d.status === 'lost' ? { current_employee_id: null } : {}),
      ...(d.locationId !== undefined ? { location_id: d.locationId } : {}),
    };
    await trx('assets').where({ id }).update(patch);
    await trx('asset_status_history').insert({
      asset_id: id,
      from_status: asset.status,
      to_status: d.status,
      note: d.note,
      changed_by: req.user!.id,
    });
    await writeAudit(req, { action: 'STATUS_CHANGE', entity: 'asset', entityId: id, oldValues: { status: asset.status }, newValues: { status: d.status, note: d.note } }, trx);
  });
  return getAssetDetail(req, id);
}

export async function disposeAsset(req: Request, id: number, d: z.infer<typeof disposeAssetSchema>) {
  await db.transaction(async (trx) => {
    const asset = await trx('assets').where({ id }).forUpdate().first();
    if (!asset) throw notFound('ไม่พบทรัพย์สิน');
    if (asset.status === 'retired') throw conflict('ทรัพย์สินนี้ถูกปลดระวางไปแล้ว');
    if (asset.current_employee_id || asset.status === 'in_use' || asset.status === 'borrowed') {
      throw badRequest('ไม่สามารถปลดระวางทรัพย์สินที่ยังมีผู้ครอบครองหรือถูกยืมอยู่ กรุณารับคืนก่อน');
    }
    const openRepair = await trx('repair_requests')
      .where({ asset_id: id })
      .whereIn('status', ['pending_review', 'in_progress', 'sent_external'])
      .first();
    if (openRepair) {
      throw badRequest('ทรัพย์สินยังมีรายการแจ้งซ่อมที่ยังไม่ปิดงาน กรุณาบันทึกผลการซ่อมให้เสร็จสิ้นก่อนปลดระวาง');
    }

    await trx('asset_disposals').insert({
      asset_id: id,
      disposal_date: d.disposalDate,
      reason: d.reason,
      condition_note: d.conditionNote,
      approved_by: req.user!.id,
    });
    await trx('assets').where({ id }).update({ status: 'retired' });
    await trx('asset_status_history').insert({
      asset_id: id,
      from_status: asset.status,
      to_status: 'retired',
      note: `ปลดระวาง (${d.reason}): ${d.conditionNote.slice(0, 200)}`,
      changed_by: req.user!.id,
    });
    await writeAudit(req, { action: 'DISPOSE', entity: 'asset', entityId: id, oldValues: { status: asset.status }, newValues: d }, trx);
  });
  return getAssetDetail(req, id);
}

// ---------------- Categories & Locations ----------------
export const listCategories = (all = false) =>
  db('asset_categories')
    .modify((q) => !all && q.where({ is_active: true }))
    .select('id', 'code', 'name', 'is_active as isActive')
    .orderBy('code')
    .then((rows) => rows.map((r: any) => ({ ...r, isActive: !!r.isActive })));

export async function createCategory(req: Request, d: z.infer<typeof categoryCreateSchema>) {
  if (await db('asset_categories').where({ code: d.code }).orWhere({ name: d.name }).first()) {
    throw conflict('รหัสหรือชื่อหมวดหมู่นี้มีอยู่แล้ว');
  }
  const [id] = await db('asset_categories').insert({ code: d.code, name: d.name, is_active: true });
  await writeAudit(req, { action: 'CREATE', entity: 'asset_category', entityId: id, newValues: d });
  return { id, code: d.code, name: d.name, isActive: true };
}

export async function updateCategory(req: Request, id: number, d: z.infer<typeof categoryUpdateSchema>) {
  const cur = await db('asset_categories').where({ id }).first();
  if (!cur) throw notFound('ไม่พบหมวดหมู่');
  if (d.name && (await db('asset_categories').where({ name: d.name }).whereNot({ id }).first())) {
    throw conflict('ชื่อหมวดหมู่นี้มีอยู่แล้ว');
  }
  const patch: Record<string, unknown> = {};
  if (d.name !== undefined) patch.name = d.name;
  if (d.isActive !== undefined) patch.is_active = d.isActive;
  if (Object.keys(patch).length) {
    await db('asset_categories').where({ id }).update(patch);
    await writeAudit(req, { action: 'UPDATE', entity: 'asset_category', entityId: id, oldValues: cur, newValues: patch });
  }
  const row = await db('asset_categories').where({ id }).first();
  return { id: row.id, code: row.code, name: row.name, isActive: !!row.is_active };
}

export const listLocations = (all = false) =>
  db('locations')
    .modify((q) => !all && q.where({ is_active: true }))
    .select('id', 'name', 'is_active as isActive')
    .orderBy('name')
    .then((rows) => rows.map((r: any) => ({ ...r, isActive: !!r.isActive })));

export async function createLocation(req: Request, d: z.infer<typeof locationCreateSchema>) {
  if (await db('locations').where({ name: d.name }).first()) throw conflict('มีสถานที่นี้อยู่แล้ว');
  const [id] = await db('locations').insert({ name: d.name, is_active: true });
  await writeAudit(req, { action: 'CREATE', entity: 'location', entityId: id, newValues: d });
  return { id, name: d.name, isActive: true };
}

export async function updateLocation(req: Request, id: number, d: z.infer<typeof locationUpdateSchema>) {
  const cur = await db('locations').where({ id }).first();
  if (!cur) throw notFound('ไม่พบสถานที่');
  if (d.name && (await db('locations').where({ name: d.name }).whereNot({ id }).first())) {
    throw conflict('มีสถานที่นี้อยู่แล้ว');
  }
  const patch: Record<string, unknown> = {};
  if (d.name !== undefined) patch.name = d.name;
  if (d.isActive !== undefined) patch.is_active = d.isActive;
  if (Object.keys(patch).length) {
    await db('locations').where({ id }).update(patch);
    await writeAudit(req, { action: 'UPDATE', entity: 'location', entityId: id, oldValues: cur, newValues: patch });
  }
  const row = await db('locations').where({ id }).first();
  return { id: row.id, name: row.name, isActive: !!row.is_active };
}

