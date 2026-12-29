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

export const REQUISITION_STATUSES = ['pending', 'approved', 'rejected', 'cancelled', 'issued'] as const;

export const requisitionListQuery = paginationSchema.extend({
  status: z.enum(REQUISITION_STATUSES).optional(),
});

export const requisitionCreateSchema = z.object({
  employeeId: z.number().int().positive().optional(),
  reason: z.string().trim().min(1, 'กรุณาระบุเหตุผลในการเบิกวัสดุ').max(1000),
  items: z
    .array(
      z.object({
        consumableId: z.number().int().positive(),
        quantityRequested: z.number().int().min(1, 'จำนวนเบิกต้องอย่างน้อย 1 หน่วย').max(100_000),
      })
    )
    .min(1, 'กรุณาเลือกวัสดุอย่างน้อย 1 รายการ')
    .max(30)
    .refine((arr) => new Set(arr.map((i) => i.consumableId)).size === arr.length, 'ห้ามเลือกวัสดุซ้ำกันในคำขอเดียว'),
});

export const requisitionReviewSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  note: z.string().trim().max(255).optional().nullable().transform((v) => (v ? v : null)),
});

export const requisitionIssueSchema = z.object({
  items: z
    .array(
      z.object({
        requisitionItemId: z.number().int().positive(),
        quantityIssued: z.number().int().min(0).max(100_000),
      })
    )
    .min(1),
  note: z.string().trim().max(255).optional().nullable().transform((v) => (v ? v : null)),
});

export const requisitionCancelSchema = z.preprocess(
  (v) => v ?? {}, // pending requests may be cancelled without sending a body
  z.object({ reason: z.string().trim().max(255).optional().nullable().transform((v) => (v ? v : null)) })
);

const canReadAll = (req: Request) => !!req.user?.permissions.includes(P.REQUISITION_READ_ALL);

const generateReqNo = (trx: Knex.Transaction) =>
  nextRunningNo(trx, { lock: 'requisition', table: 'requisition_requests', column: 'request_no', prefix: `REQ-${currentYear()}-` });

async function attachReqItems(rows: any[]) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const items = await db('requisition_items as ri')
    .join('consumables as c', 'c.id', 'ri.consumable_id')
    .whereIn('ri.requisition_request_id', ids)
    .select(
      'ri.id',
      'ri.requisition_request_id as requisitionRequestId',
      'ri.consumable_id as consumableId',
      'c.code as consumableCode',
      'c.name as consumableName',
      'c.unit',
      'c.quantity_on_hand as quantityOnHand',
      'ri.quantity_requested as quantityRequested',
      'ri.quantity_issued as quantityIssued'
    );

  const byReq = new Map<number, any[]>();
  for (const it of items) {
    const list = byReq.get(it.requisitionRequestId) ?? [];
    list.push({
      ...it,
      quantityOnHand: Number(it.quantityOnHand),
      quantityRequested: Number(it.quantityRequested),
      quantityIssued: it.quantityIssued != null ? Number(it.quantityIssued) : null,
    });
    byReq.set(it.requisitionRequestId, list);
  }
  return rows.map((r) => ({ ...r, items: byReq.get(r.id) ?? [] }));
}

const baseReqQuery = () =>
  db('requisition_requests as rr')
    .join('employees as e', 'e.id', 'rr.employee_id')
    .leftJoin('departments as d', 'd.id', 'e.department_id')
    .leftJoin('users as rev', 'rev.id', 'rr.reviewed_by')
    .leftJoin('users as can', 'can.id', 'rr.cancelled_by')
    .leftJoin('users as iss', 'iss.id', 'rr.issued_by')
    .select(
      'rr.id',
      'rr.request_no as requestNo',
      'rr.employee_id as employeeId',
      'e.employee_code as employeeCode',
      db.raw("CONCAT_WS(' ', e.first_name, e.last_name) as employeeName"),
      'd.name as departmentName',
      'rr.reason',
      'rr.status',
      'rev.username as reviewedBy',
      'rr.reviewed_at as reviewedAt',
      'rr.review_note as reviewNote',
      'iss.username as issuedBy',
      'rr.issued_at as issuedAt',
      'rr.cancel_reason as cancelReason',
      'can.username as cancelledBy',
      'rr.cancelled_at as cancelledAt',
      'rr.created_by as createdById',
      'rr.created_at as createdAt'
    );

export async function listRequisitions(req: Request, q: z.infer<typeof requisitionListQuery>) {
  const qb = baseReqQuery();
  if (!canReadAll(req)) {
    if (!req.user?.employeeId) return pageResult([], 0, q.page, q.pageSize);
    qb.where('rr.employee_id', req.user.employeeId);
  }
  if (q.status) qb.where('rr.status', q.status);
  if (q.search) {
    const s = `%${escapeLike(q.search)}%`;
    qb.where((b) =>
      b
        .whereRaw('rr.request_no LIKE ?', [s])
        .orWhereRaw("CONCAT_WS(' ', e.first_name, e.last_name) LIKE ?", [s])
        .orWhereRaw('e.employee_code LIKE ?', [s])
        .orWhereRaw('rr.reason LIKE ?', [s])
    );
  }

  const [{ total }] = await qb.clone().clearSelect().count({ total: '*' });
  const rows = await qb.orderBy('rr.id', 'desc').limit(q.pageSize).offset((q.page - 1) * q.pageSize);
  return pageResult(await attachReqItems(rows), Number(total), q.page, q.pageSize);
}

export async function getRequisition(req: Request, id: number) {
  const row = await baseReqQuery().where('rr.id', id).first();
  if (!row) throw notFound('ไม่พบใบคำขอเบิกวัสดุ');
  if (!canReadAll(req) && row.employeeId !== req.user?.employeeId) {
    throw forbidden('คุณไม่มีสิทธิ์เข้าถึงคำขอของผู้ใช้อื่น');
  }
  const [withItems] = await attachReqItems([row]);
  return withItems;
}

export async function createRequisition(req: Request, d: z.infer<typeof requisitionCreateSchema>) {
  let targetEmpId = req.user?.employeeId ?? null;
  if (d.employeeId && canReadAll(req)) targetEmpId = d.employeeId;
  if (!targetEmpId) {
    throw badRequest('บัญชีผู้ใช้นี้ยังไม่ได้ผูกกับข้อมูลพนักงาน กรุณาเลือกพนักงานหรือผูกบัญชีก่อน');
  }

  const newId = await db.transaction(async (trx) => {
    const emp = await trx('employees').where({ id: targetEmpId }).first();
    if (!emp || emp.status !== 'active') throw badRequest('พนักงานต้องอยู่ในสถานะปฏิบัติงาน');

    const sortedItems = [...d.items].sort((a, b) => a.consumableId - b.consumableId);
    const consumables = await trx('consumables').whereIn('id', sortedItems.map((i) => i.consumableId));
    const cMap = new Map<number, any>(consumables.map((c: any) => [c.id, c]));

    for (const it of sortedItems) {
      const c = cMap.get(it.consumableId);
      if (!c || !c.is_active) throw badRequest('วัสดุบางรายการไม่มีในระบบหรือถูกปิดใช้งาน');
      if (Number(c.quantity_on_hand) < it.quantityRequested) {
        throw badRequest(`วัสดุ "${c.name}" มีคงเหลือไม่พอ (คงเหลือ ${c.quantity_on_hand} ${c.unit}, ขอเบิก ${it.quantityRequested} ${c.unit})`);
      }
    }

    const requestNo = await generateReqNo(trx);
    const [id] = await trx('requisition_requests').insert({
      request_no: requestNo,
      employee_id: targetEmpId,
      reason: d.reason,
      status: 'pending',
      created_by: req.user!.id,
    });

    await trx('requisition_items').insert(
      sortedItems.map((it) => ({
        requisition_request_id: id,
        consumable_id: it.consumableId,
        quantity_requested: it.quantityRequested,
      }))
    );
    await writeAudit(req, { action: 'CREATE', entity: 'requisition_request', entityId: id, newValues: { requestNo, employeeId: targetEmpId, items: sortedItems } }, trx);
    return id;
  });

  return getRequisition(req, newId);
}

export async function reviewRequisition(req: Request, id: number, d: z.infer<typeof requisitionReviewSchema>) {
  await db.transaction(async (trx) => {
    const row = await trx('requisition_requests').where({ id }).forUpdate().first();
    if (!row) throw notFound('ไม่พบใบคำขอเบิกวัสดุ');
    if (row.status !== 'pending') throw badRequest('ดำเนินการได้เฉพาะคำขอที่รออนุมัติเท่านั้น');

    if (
      (req.user!.employeeId && req.user!.employeeId === row.employee_id) ||
      (row.created_by === req.user!.id && req.user!.role !== 'admin')
    ) {
      throw forbidden('ไม่สามารถอนุมัติหรือปฏิเสธคำขอของตนเองได้');
    }

    await trx('requisition_requests').where({ id }).update({
      status: d.decision,
      reviewed_by: req.user!.id,
      reviewed_at: new Date(),
      review_note: d.note,
    });
    await writeAudit(req, { action: d.decision === 'approved' ? 'APPROVE' : 'REJECT', entity: 'requisition_request', entityId: id, newValues: d }, trx);
  });
  return getRequisition(req, id);
}

export async function cancelRequisition(req: Request, id: number, d: z.infer<typeof requisitionCancelSchema>) {
  await db.transaction(async (trx) => {
    const row = await trx('requisition_requests').where({ id }).forUpdate().first();
    if (!row) throw notFound('ไม่พบใบคำขอเบิกวัสดุ');
    const isOwner = (req.user?.employeeId && row.employee_id === req.user.employeeId) || row.created_by === req.user?.id;
    if (!isOwner && !req.user?.permissions.includes(P.REQUISITION_APPROVE)) {
      throw forbidden('คุณไม่มีสิทธิ์ยกเลิกคำขอนี้');
    }
    if (row.status !== 'pending' && row.status !== 'approved') {
      throw badRequest('ยกเลิกได้เฉพาะคำขอที่รออนุมัติ หรืออนุมัติแล้วแต่ยังไม่ได้จ่ายวัสดุ');
    }
    if (row.status === 'approved' && !d.reason) throw badRequest('กรุณาระบุเหตุผลในการยกเลิกคำขอที่อนุมัติแล้ว');
    await trx('requisition_requests').where({ id }).update({
      status: 'cancelled',
      cancel_reason: d.reason,
      cancelled_by: req.user!.id,
      cancelled_at: new Date(),
    });
    await writeAudit(req, { action: 'CANCEL', entity: 'requisition_request', entityId: id, oldValues: { status: row.status }, newValues: { status: 'cancelled', reason: d.reason } }, trx);
  });
  return getRequisition(req, id);
}

export async function issueRequisition(req: Request, id: number, d: z.infer<typeof requisitionIssueSchema>) {
  await db.transaction(async (trx) => {
    const row = await trx('requisition_requests').where({ id }).forUpdate().first();
    if (!row) throw notFound('ไม่พบใบคำขอเบิกวัสดุ');
    if (row.status !== 'approved') throw badRequest('จ่ายวัสดุได้เฉพาะคำขอที่ได้รับการอนุมัติแล้วเท่านั้น');

    const reqItems = await trx('requisition_items').where({ requisition_request_id: id }).orderBy('consumable_id').forUpdate();
    const issueMap = new Map<number, number>(d.items.map((i) => [i.requisitionItemId, i.quantityIssued]));

    if (issueMap.size !== reqItems.length || reqItems.some((ri: any) => !issueMap.has(ri.id))) {
      throw badRequest('กรุณาระบุจำนวนจ่ายจริงให้ครบทุกรายการ');
    }

    let totalIssued = 0;
    for (const ri of reqItems) {
      const qty = issueMap.get(ri.id)!;
      if (qty > Number(ri.quantity_requested)) {
        throw badRequest('จำนวนจ่ายจริงต้องไม่เกินจำนวนที่ขอเบิก');
      }
      totalIssued += qty;
    }
    if (totalIssued === 0) throw badRequest('ต้องมีจำนวนเบิกจ่ายจริงมากกว่า 0 อย่างน้อย 1 รายการ');

    const consumableIds = reqItems.map((ri: any) => ri.consumable_id).sort((a, b) => a - b);
    const consumables = await trx('consumables').whereIn('id', consumableIds).orderBy('id').forUpdate();
    const cMap = new Map<number, any>(consumables.map((c: any) => [c.id, c]));

    for (const ri of reqItems) {
      const qty = issueMap.get(ri.id)!;
      const c = cMap.get(ri.consumable_id);
      if (Number(c.quantity_on_hand) < qty) {
        throw conflict(`วัสดุ "${c.name}" มีคงเหลือไม่พอจ่าย (คงเหลือ ${c.quantity_on_hand} ${c.unit}, จ่าย ${qty} ${c.unit})`);
      }
    }

    for (const ri of reqItems) {
      const qty = issueMap.get(ri.id)!;
      const c = cMap.get(ri.consumable_id);
      await trx('requisition_items').where({ id: ri.id }).update({ quantity_issued: qty });
      if (qty > 0) {
        const balanceAfter = Number(c.quantity_on_hand) - qty;
        await trx('consumables').where({ id: c.id }).update({ quantity_on_hand: balanceAfter });
        await trx('consumable_transactions').insert({
          consumable_id: c.id,
          type: 'OUT',
          quantity: -qty,
          balance_after: balanceAfter,
          requisition_item_id: ri.id,
          note: d.note ?? `เบิกตามใบคำขอ ${row.request_no}`,
          created_by: req.user!.id,
        });
      }
    }

    await trx('requisition_requests').where({ id }).update({
      status: 'issued',
      issued_by: req.user!.id,
      issued_at: new Date(),
    });
    await writeAudit(req, { action: 'ISSUE', entity: 'requisition_request', entityId: id, newValues: d }, trx);
  });

  return getRequisition(req, id);
}

