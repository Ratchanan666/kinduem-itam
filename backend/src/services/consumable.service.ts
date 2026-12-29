import { Request } from 'express';
import { z } from 'zod';
import { db } from '../db/knex';
import { badRequest, conflict, notFound } from '../utils/errors';
import { writeAudit } from '../utils/audit';
import { escapeLike, pageResult, paginationSchema } from '../utils/pagination';
import { nextRunningNo } from '../utils/sequence';

const optStr = (max: number) =>
  z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));

export const consumableListQuery = paginationSchema.extend({
  category: z.string().trim().max(80).optional(),
  lowStock: z.enum(['true', 'false']).optional(),
  includeInactive: z.enum(['true', 'false']).optional(),
});

export const consumableCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9._-]{1,29}$/, 'รหัสวัสดุใช้ได้เฉพาะ A-Z, 0-9, . _ -')
    .optional()
    .nullable()
    .or(z.literal(''))
    .transform((v) => (v ? v : null)),
  name: z.string().trim().min(1, 'กรุณากรอกชื่อวัสดุ').max(150),
  category: optStr(80),
  unit: z.string().trim().min(1, 'กรุณาระบุหน่วยนับย่อย (เช่น ชิ้น, หัว, เส้น)').max(30),
  reorderLevel: z.number().int().min(0).max(1_000_000).default(0),
  initialQuantity: z.number().int().min(0).max(1_000_000).default(0),
  packCount: z.number().int().min(1).max(100_000).nullable().optional(),
  packSize: z.number().int().min(1).max(100_000).nullable().optional(),
  note: optStr(255),
});

export const consumableUpdateSchema = z.object({
  name: z.string().trim().min(1, 'กรุณากรอกชื่อวัสดุ').max(150),
  category: optStr(80),
  unit: z.string().trim().min(1, 'กรุณาระบุหน่วยนับ').max(30),
  reorderLevel: z.number().int().min(0).max(1_000_000),
  isActive: z.boolean().default(true),
});

export const receiveStockSchema = z.object({
  packCount: z.number().int().min(1).max(100_000).nullable().optional(),
  packSize: z.number().int().min(1).max(100_000).nullable().optional(),
  quantity: z.number().int().min(1).max(1_000_000).optional(),
  note: optStr(255),
});

export const adjustStockSchema = z.object({
  delta: z.number().int().refine((n) => n !== 0, 'จำนวนปรับยอดต้องไม่เป็น 0'),
  note: z.string().trim().min(1, 'กรุณาระบุเหตุผลการปรับยอด').max(255),
});

function resolveReceiveQty(d: { packCount?: number | null; packSize?: number | null; quantity?: number }): {
  qty: number;
  packCount: number | null;
  packSize: number | null;
} {
  if (d.packCount != null || d.packSize != null) {
    if (!d.packCount || !d.packSize) {
      throw badRequest('กรณีรับเข้าเป็นกล่อง/แพ็ก กรุณาระบุทั้งจำนวนแพ็กและจำนวนหน่วยย่อยต่อแพ็ก');
    }
    const computed = d.packCount * d.packSize;
    if (d.quantity !== undefined && d.quantity !== computed) {
      throw badRequest(`จำนวนรวม (${d.quantity}) ไม่ตรงกับ ${d.packCount} × ${d.packSize} = ${computed}`);
    }
    return { qty: computed, packCount: d.packCount, packSize: d.packSize };
  }
  if (!d.quantity || d.quantity < 1) {
    throw badRequest('กรุณาระบุจำนวนรับเข้า (หน่วยย่อย)');
  }
  return { qty: d.quantity, packCount: null, packSize: null };
}

const baseConsumableQuery = () => {
  const txSummary = db('consumable_transactions')
    .groupBy('consumable_id')
    .select(
      'consumable_id',
      db.raw("COALESCE(SUM(CASE WHEN type = 'IN' THEN quantity ELSE 0 END), 0) as total_received"),
      db.raw("COALESCE(SUM(CASE WHEN type = 'OUT' THEN -quantity ELSE 0 END), 0) as total_issued"),
      db.raw("MAX(CASE WHEN type = 'IN' THEN created_at ELSE NULL END) as last_received_at")
    )
    .as('tx');

  return db('consumables as c')
    .leftJoin(txSummary, 'tx.consumable_id', 'c.id')
    .select(
      'c.id',
      'c.code',
      'c.name',
      'c.category',
      'c.unit',
      'c.quantity_on_hand as quantityOnHand',
      'c.reorder_level as reorderLevel',
      'c.is_active as isActive',
      db.raw('COALESCE(tx.total_received, 0) as totalReceived'),
      db.raw('COALESCE(tx.total_issued, 0) as totalIssued'),
      'tx.last_received_at as lastReceivedAt',
      'c.created_at as createdAt',
      'c.updated_at as updatedAt'
    );
};

const normalizeRow = (r: any) => ({
  ...r,
  quantityOnHand: Number(r.quantityOnHand),
  reorderLevel: Number(r.reorderLevel),
  totalReceived: Number(r.totalReceived),
  totalIssued: Number(r.totalIssued),
  isActive: !!r.isActive,
  isLowStock: Number(r.quantityOnHand) <= Number(r.reorderLevel),
});

export async function listConsumables(q: z.infer<typeof consumableListQuery>) {
  const qb = baseConsumableQuery();
  if (q.includeInactive !== 'true') qb.where('c.is_active', true);
  if (q.search) {
    const s = `%${escapeLike(q.search)}%`;
    qb.where((b) => b.whereRaw('c.code LIKE ?', [s]).orWhereRaw('c.name LIKE ?', [s]).orWhereRaw('c.category LIKE ?', [s]));
  }
  if (q.category) qb.where('c.category', q.category);
  if (q.lowStock === 'true') qb.whereRaw('c.quantity_on_hand <= c.reorder_level');

  const countQb = db('consumables as c');
  if (q.includeInactive !== 'true') countQb.where('c.is_active', true);
  if (q.search) {
    const s = `%${escapeLike(q.search)}%`;
    countQb.where((b) => b.whereRaw('c.code LIKE ?', [s]).orWhereRaw('c.name LIKE ?', [s]).orWhereRaw('c.category LIKE ?', [s]));
  }
  if (q.category) countQb.where('c.category', q.category);
  if (q.lowStock === 'true') countQb.whereRaw('c.quantity_on_hand <= c.reorder_level');

  const [{ total }] = await countQb.count({ total: '*' });
  const rows = await qb.orderBy('c.code').limit(q.pageSize).offset((q.page - 1) * q.pageSize);
  return pageResult(rows.map(normalizeRow), Number(total), q.page, q.pageSize);
}

export async function getConsumable(id: number) {
  const row = await baseConsumableQuery().where('c.id', id).first();
  if (!row) throw notFound('ไม่พบข้อมูลวัสดุสิ้นเปลือง');
  return normalizeRow(row);
}

export async function createConsumable(req: Request, d: z.infer<typeof consumableCreateSchema>) {
  let initQty = d.initialQuantity ?? 0;
  let packCount: number | null = null;
  let packSize: number | null = null;
  if (d.packCount != null || d.packSize != null) {
    const r = resolveReceiveQty({ packCount: d.packCount, packSize: d.packSize });
    initQty = r.qty;
    packCount = r.packCount;
    packSize = r.packSize;
  }

  const newId = await db.transaction(async (trx) => {
    let code = d.code;
    if (!code) code = await nextRunningNo(trx, { lock: 'consumable', table: 'consumables', column: 'code', prefix: 'CON-' });
    if (await trx('consumables').where({ code }).first()) throw conflict(`รหัสวัสดุ "${code}" มีอยู่แล้ว`);

    const [id] = await trx('consumables').insert({
      code,
      name: d.name,
      category: d.category,
      unit: d.unit,
      quantity_on_hand: initQty,
      reorder_level: d.reorderLevel,
      is_active: true,
    });

    if (initQty > 0) {
      await trx('consumable_transactions').insert({
        consumable_id: id,
        type: 'IN',
        quantity: initQty,
        balance_after: initQty,
        pack_count: packCount,
        pack_size: packSize,
        note: d.note ?? 'ยอดรับเข้าเริ่มต้น',
        created_by: req.user!.id,
      });
    }
    await writeAudit(req, { action: 'CREATE', entity: 'consumable', entityId: id, newValues: { ...d, code, initQty } }, trx);
    return id;
  });

  return getConsumable(newId);
}

export async function updateConsumable(req: Request, id: number, d: z.infer<typeof consumableUpdateSchema>) {
  await db.transaction(async (trx) => {
    const cur = await trx('consumables').where({ id }).forUpdate().first();
    if (!cur) throw notFound('ไม่พบข้อมูลวัสดุสิ้นเปลือง');
    const patch = {
      name: d.name,
      category: d.category,
      unit: d.unit,
      reorder_level: d.reorderLevel,
      is_active: d.isActive,
    };
    await trx('consumables').where({ id }).update(patch);
    await writeAudit(req, { action: 'UPDATE', entity: 'consumable', entityId: id, oldValues: cur, newValues: patch }, trx);
  });
  return getConsumable(id);
}

export async function receiveStock(req: Request, id: number, d: z.infer<typeof receiveStockSchema>) {
  const { qty, packCount, packSize } = resolveReceiveQty(d);
  await db.transaction(async (trx) => {
    const cur = await trx('consumables').where({ id }).forUpdate().first();
    if (!cur) throw notFound('ไม่พบข้อมูลวัสดุสิ้นเปลือง');
    if (!cur.is_active) throw badRequest('วัสดุนี้ถูกปิดใช้งานแล้ว');

    const balanceAfter = Number(cur.quantity_on_hand) + qty;
    await trx('consumables').where({ id }).update({ quantity_on_hand: balanceAfter });
    await trx('consumable_transactions').insert({
      consumable_id: id,
      type: 'IN',
      quantity: qty,
      balance_after: balanceAfter,
      pack_count: packCount,
      pack_size: packSize,
      note: d.note ?? (packCount ? `รับเข้า ${packCount} แพ็ก × ${packSize} ${cur.unit}` : `รับเข้า ${qty} ${cur.unit}`),
      created_by: req.user!.id,
    });
    await writeAudit(req, { action: 'RECEIVE_STOCK', entity: 'consumable', entityId: id, newValues: { qty, packCount, packSize, balanceAfter } }, trx);
  });
  return getConsumable(id);
}

export async function adjustStock(req: Request, id: number, d: z.infer<typeof adjustStockSchema>) {
  await db.transaction(async (trx) => {
    const cur = await trx('consumables').where({ id }).forUpdate().first();
    if (!cur) throw notFound('ไม่พบข้อมูลวัสดุสิ้นเปลือง');
    const balanceAfter = Number(cur.quantity_on_hand) + d.delta;
    if (balanceAfter < 0) {
      throw badRequest(`ไม่สามารถปรับลดเกินจำนวนคงเหลือได้ (คงเหลือ ${cur.quantity_on_hand} ${cur.unit})`);
    }
    await trx('consumables').where({ id }).update({ quantity_on_hand: balanceAfter });
    await trx('consumable_transactions').insert({
      consumable_id: id,
      type: 'ADJUST',
      quantity: d.delta,
      balance_after: balanceAfter,
      note: d.note,
      created_by: req.user!.id,
    });
    await writeAudit(
      req,
      { action: 'ADJUST_STOCK', entity: 'consumable', entityId: id, oldValues: { quantityOnHand: cur.quantity_on_hand }, newValues: { delta: d.delta, balanceAfter, note: d.note } },
      trx
    );
  });
  return getConsumable(id);
}

export async function listTransactions(id: number, q: z.infer<typeof paginationSchema>) {
  const exists = await db('consumables').where({ id }).first();
  if (!exists) throw notFound('ไม่พบข้อมูลวัสดุสิ้นเปลือง');

  const qb = db('consumable_transactions as t')
    .leftJoin('users as u', 'u.id', 't.created_by')
    .leftJoin('requisition_items as ri', 'ri.id', 't.requisition_item_id')
    .leftJoin('requisition_requests as rr', 'rr.id', 'ri.requisition_request_id')
    .leftJoin('employees as e', 'e.id', 'rr.employee_id')
    .where('t.consumable_id', id);

  const [{ total }] = await qb.clone().count({ total: '*' });
  const items = await qb
    .orderBy('t.id', 'desc')
    .limit(q.pageSize)
    .offset((q.page - 1) * q.pageSize)
    .select(
      't.id',
      't.type',
      't.quantity',
      't.balance_after as balanceAfter',
      't.pack_count as packCount',
      't.pack_size as packSize',
      't.note',
      'u.username as createdBy',
      'rr.request_no as requisitionNo',
      db.raw("NULLIF(TRIM(CONCAT_WS(' ', e.first_name, e.last_name)), '') as requesterName"),
      't.created_at as createdAt'
    );
  return pageResult(items, Number(total), q.page, q.pageSize);
}

