import { Request } from 'express';
import { z } from 'zod';
import type { Knex } from 'knex';
import { db } from '../db/knex';
import { PERMISSIONS as P } from '../config/permissions';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors';
import { writeAudit } from '../utils/audit';
import { escapeLike, pageResult, paginationSchema } from '../utils/pagination';
import { currentYear, optionalDate, requiredDate } from '../utils/date';
import { nextRunningNo } from '../utils/sequence';

export const BORROW_STATUSES = ['pending', 'approved', 'rejected', 'cancelled', 'handed_over', 'returned'] as const;

export const borrowListQuery = paginationSchema.extend({
  status: z.enum(BORROW_STATUSES).optional(),
});

export const borrowCreateSchema = z
  .object({
    employeeId: z.number().int().positive().optional(),
    reason: z.string().trim().min(1, 'กรุณาระบุเหตุผลในการยืม').max(1000),
    neededDate: requiredDate('กรุณาระบุวันที่ต้องการใช้งานให้ถูกต้อง'),
    expectedReturnDate: optionalDate('วันที่คืนไม่ถูกต้อง'),
    assetIds: z
      .array(z.number().int().positive())
      .min(1, 'กรุณาเลือกอุปกรณ์ที่ต้องการยืมอย่างน้อย 1 รายการ')
      .max(20)
      .refine((arr) => new Set(arr).size === arr.length, 'ห้ามเลือกอุปกรณ์ซ้ำกันในคำขอเดียว'),
  })
  .refine((d) => !d.expectedReturnDate || d.expectedReturnDate >= d.neededDate, {
    message: 'กำหนดวันคืนต้องไม่ก่อนวันที่ต้องการใช้งาน',
    path: ['expectedReturnDate'],
  });

export const borrowReviewSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  note: z.string().trim().max(255).optional().nullable().transform((v) => (v ? v : null)),
});

export const borrowReturnSchema = z.object({
  items: z
    .array(
      z.object({
        borrowItemId: z.number().int().positive(),
        returnCondition: z.string().trim().max(255).optional().nullable().transform((v) => (v ? v : null)),
        damaged: z.boolean().default(false),
      })
    )
    .min(1, 'กรุณาเลือกรายการที่รับคืนอย่างน้อย 1 รายการ'),
});

export const borrowCancelSchema = z.preprocess(
  (v) => v ?? {}, // pending requests may be cancelled without sending a body
  z.object({ reason: z.string().trim().max(255).optional().nullable().transform((v) => (v ? v : null)) })
);

const canReadAll = (req: Request) => !!req.user?.permissions.includes(P.BORROW_READ_ALL);

const generateBorrowNo = (trx: Knex.Transaction) =>
  nextRunningNo(trx, { lock: 'borrow', table: 'borrow_requests', column: 'request_no', prefix: `BRW-${currentYear()}-` });

async function attachBorrowItems(rows: any[]) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const items = await db('borrow_items as bi')
    .join('assets as a', 'a.id', 'bi.asset_id')
    .join('asset_categories as c', 'c.id', 'a.category_id')
    .leftJoin('users as hu', 'hu.id', 'bi.handed_over_by')
    .leftJoin('users as ru', 'ru.id', 'bi.received_by')
    .whereIn('bi.borrow_request_id', ids)
    .select(
      'bi.id',
      'bi.borrow_request_id as borrowRequestId',
      'bi.asset_id as assetId',
      'a.asset_code as assetCode',
      'a.name as assetName',
      'a.status as currentAssetStatus',
      'c.name as categoryName',
      'bi.handed_over_at as handedOverAt',
      'hu.username as handedOverBy',
      'bi.returned_at as returnedAt',
      'ru.username as receivedBy',
      'bi.return_condition as returnCondition'
    );

  const byReq = new Map<number, any[]>();
  for (const it of items) {
    const list = byReq.get(it.borrowRequestId) ?? [];
    list.push(it);
    byReq.set(it.borrowRequestId, list);
  }
  return rows.map((r) => ({ ...r, items: byReq.get(r.id) ?? [] }));
}

const baseBorrowQuery = () =>
  db('borrow_requests as br')
    .join('employees as e', 'e.id', 'br.employee_id')
    .leftJoin('departments as d', 'd.id', 'e.department_id')
    .leftJoin('users as rev', 'rev.id', 'br.reviewed_by')
    .leftJoin('users as can', 'can.id', 'br.cancelled_by')
    .select(
      'br.id',
      'br.request_no as requestNo',
      'br.employee_id as employeeId',
      'e.employee_code as employeeCode',
      db.raw("CONCAT_WS(' ', e.first_name, e.last_name) as employeeName"),
      'd.name as departmentName',
      'br.reason',
      'br.needed_date as neededDate',
      'br.expected_return_date as expectedReturnDate',
      'br.status',
      'br.reviewed_by as reviewedById',
      'rev.username as reviewedBy',
      'br.reviewed_at as reviewedAt',
      'br.review_note as reviewNote',
      'br.cancel_reason as cancelReason',
      'can.username as cancelledBy',
      'br.cancelled_at as cancelledAt',
      'br.created_by as createdById',
      'br.created_at as createdAt'
    );

export async function listBorrows(req: Request, q: z.infer<typeof borrowListQuery>) {
  const qb = baseBorrowQuery();
  if (!canReadAll(req)) {
    if (!req.user?.employeeId) return pageResult([], 0, q.page, q.pageSize);
    qb.where('br.employee_id', req.user.employeeId);
  }
  if (q.status) qb.where('br.status', q.status);
  if (q.search) {
    const s = `%${escapeLike(q.search)}%`;
    qb.where((b) =>
      b
        .whereRaw('br.request_no LIKE ?', [s])
        .orWhereRaw("CONCAT_WS(' ', e.first_name, e.last_name) LIKE ?", [s])
        .orWhereRaw('e.employee_code LIKE ?', [s])
        .orWhereRaw('br.reason LIKE ?', [s])
    );
  }

  const [{ total }] = await qb.clone().clearSelect().count({ total: '*' });
  const rows = await qb.orderBy('br.id', 'desc').limit(q.pageSize).offset((q.page - 1) * q.pageSize);
  return pageResult(await attachBorrowItems(rows), Number(total), q.page, q.pageSize);
}

export async function getBorrow(req: Request, id: number) {
  const row = await baseBorrowQuery().where('br.id', id).first();
  if (!row) throw notFound('ไม่พบคำขอยืมอุปกรณ์');
  if (!canReadAll(req) && row.employeeId !== req.user?.employeeId) {
    throw forbidden('คุณไม่มีสิทธิ์เข้าถึงคำขอของผู้ใช้อื่น');
  }
  const [withItems] = await attachBorrowItems([row]);
  return withItems;
}

export async function createBorrow(req: Request, d: z.infer<typeof borrowCreateSchema>) {
  let targetEmpId = req.user?.employeeId ?? null;
  if (d.employeeId && canReadAll(req)) {
    targetEmpId = d.employeeId;
  }
  if (!targetEmpId) {
    throw badRequest('บัญชีผู้ใช้นี้ยังไม่ได้ผูกกับข้อมูลพนักงาน กรุณาเลือกพนักงานหรือผูกบัญชีก่อน');
  }

  const newId = await db.transaction(async (trx) => {
    const emp = await trx('employees').where({ id: targetEmpId }).first();
    if (!emp || emp.status !== 'active') throw badRequest('พนักงานต้องอยู่ในสถานะปฏิบัติงาน');

    const sortedIds = [...d.assetIds].sort((a, b) => a - b);
    const assets = await trx('assets').whereIn('id', sortedIds).forUpdate();
    if (assets.length !== sortedIds.length) throw badRequest('ไม่พบอุปกรณ์บางรายการที่เลือก');

    const unavailable = assets.filter((a: any) => a.status !== 'available');
    if (unavailable.length) {
      throw conflict(`อุปกรณ์ไม่พร้อมให้ยืม: ${unavailable.map((a: any) => a.asset_code).join(', ')}`);
    }

    const requestNo = await generateBorrowNo(trx);
    const [id] = await trx('borrow_requests').insert({
      request_no: requestNo,
      employee_id: targetEmpId,
      reason: d.reason,
      needed_date: d.neededDate,
      expected_return_date: d.expectedReturnDate,
      status: 'pending',
      created_by: req.user!.id,
    });

    await trx('borrow_items').insert(sortedIds.map((assetId) => ({ borrow_request_id: id, asset_id: assetId })));
    await writeAudit(req, { action: 'CREATE', entity: 'borrow_request', entityId: id, newValues: { requestNo, employeeId: targetEmpId, assetIds: sortedIds } }, trx);
    return id;
  });

  return getBorrow(req, newId);
}

export async function reviewBorrow(req: Request, id: number, d: z.infer<typeof borrowReviewSchema>) {
  await db.transaction(async (trx) => {
    const row = await trx('borrow_requests').where({ id }).forUpdate().first();
    if (!row) throw notFound('ไม่พบคำขอยืมอุปกรณ์');
    if (row.status !== 'pending') throw badRequest('ดำเนินการได้เฉพาะคำขอที่รออนุมัติเท่านั้น');

    if (
      (req.user!.employeeId && req.user!.employeeId === row.employee_id) ||
      (row.created_by === req.user!.id && req.user!.role !== 'admin')
    ) {
      throw forbidden('ไม่สามารถอนุมัติหรือปฏิเสธคำขอของตนเองได้');
    }

    if (d.decision === 'approved') {
      const items = await trx('borrow_items as bi')
        .join('assets as a', 'a.id', 'bi.asset_id')
        .where('bi.borrow_request_id', id)
        .select('a.asset_code', 'a.status');
      const notReady = items.filter((a: any) => a.status !== 'available');
      if (notReady.length) {
        throw conflict(`ไม่สามารถอนุมัติได้ เนื่องจากอุปกรณ์ไม่พร้อมใช้งานแล้ว: ${notReady.map((a: any) => a.asset_code).join(', ')}`);
      }
    }

    await trx('borrow_requests').where({ id }).update({
      status: d.decision,
      reviewed_by: req.user!.id,
      reviewed_at: new Date(),
      review_note: d.note,
    });
    await writeAudit(req, { action: d.decision === 'approved' ? 'APPROVE' : 'REJECT', entity: 'borrow_request', entityId: id, newValues: d }, trx);
  });
  return getBorrow(req, id);
}

export async function cancelBorrow(req: Request, id: number, d: z.infer<typeof borrowCancelSchema>) {
  await db.transaction(async (trx) => {
    const row = await trx('borrow_requests').where({ id }).forUpdate().first();
    if (!row) throw notFound('ไม่พบคำขอยืมอุปกรณ์');
    const isOwner = (req.user?.employeeId && row.employee_id === req.user.employeeId) || row.created_by === req.user?.id;
    if (!isOwner && !req.user?.permissions.includes(P.BORROW_APPROVE)) {
      throw forbidden('คุณไม่มีสิทธิ์ยกเลิกคำขอนี้');
    }
    if (row.status !== 'pending' && row.status !== 'approved') {
      throw badRequest('ยกเลิกได้เฉพาะคำขอที่รออนุมัติ หรืออนุมัติแล้วแต่ยังไม่ได้ส่งมอบ');
    }
    if (row.status === 'approved' && !d.reason) throw badRequest('กรุณาระบุเหตุผลในการยกเลิกคำขอที่อนุมัติแล้ว');
    await trx('borrow_requests').where({ id }).update({
      status: 'cancelled',
      cancel_reason: d.reason,
      cancelled_by: req.user!.id,
      cancelled_at: new Date(),
    });
    await writeAudit(req, { action: 'CANCEL', entity: 'borrow_request', entityId: id, oldValues: { status: row.status }, newValues: { status: 'cancelled', reason: d.reason } }, trx);
  });
  return getBorrow(req, id);
}

export async function handoverBorrow(req: Request, id: number) {
  await db.transaction(async (trx) => {
    const row = await trx('borrow_requests').where({ id }).forUpdate().first();
    if (!row) throw notFound('ไม่พบคำขอยืมอุปกรณ์');
    if (row.status !== 'approved') throw badRequest('ส่งมอบได้เฉพาะคำขอที่ได้รับการอนุมัติแล้วเท่านั้น');

    const emp = await trx('employees').where({ id: row.employee_id }).first();
    if (!emp || emp.status !== 'active') throw badRequest('ผู้ยืมไม่ได้อยู่ในสถานะปฏิบัติงาน');

    const bItems = await trx('borrow_items').where({ borrow_request_id: id }).orderBy('asset_id').forUpdate();
    const assetIds = bItems.map((b: any) => b.asset_id);
    const assets = await trx('assets').whereIn('id', assetIds).orderBy('id').forUpdate();

    const unavailable = assets.filter((a: any) => a.status !== 'available' || a.current_employee_id !== null);
    if (unavailable.length) {
      throw conflict(`ส่งมอบไม่ได้ อุปกรณ์ไม่พร้อมใช้งาน: ${unavailable.map((a: any) => a.asset_code).join(', ')}`);
    }

    const now = new Date();
    for (const a of assets) {
      await trx('asset_assignments').insert({
        asset_id: a.id,
        employee_id: row.employee_id,
        type: 'borrow',
        assigned_at: now,
        assigned_by: req.user!.id,
        note: `ยืมตามใบคำขอ ${row.request_no}`,
      });
      await trx('assets').where({ id: a.id }).update({
        status: 'borrowed',
        current_employee_id: row.employee_id,
      });
      await trx('asset_status_history').insert({
        asset_id: a.id,
        from_status: a.status,
        to_status: 'borrowed',
        note: `ส่งมอบการยืม (${row.request_no})`,
        changed_by: req.user!.id,
      });
    }

    await trx('borrow_items').where({ borrow_request_id: id }).update({
      handed_over_at: now,
      handed_over_by: req.user!.id,
    });
    await trx('borrow_requests').where({ id }).update({ status: 'handed_over' });
    await writeAudit(req, { action: 'HANDOVER', entity: 'borrow_request', entityId: id, newValues: { assetIds } }, trx);
  });

  return getBorrow(req, id);
}

export async function returnBorrow(req: Request, id: number, d: z.infer<typeof borrowReturnSchema>) {
  await db.transaction(async (trx) => {
    const row = await trx('borrow_requests').where({ id }).forUpdate().first();
    if (!row) throw notFound('ไม่พบคำขอยืมอุปกรณ์');
    if (row.status !== 'handed_over') throw badRequest('รับคืนได้เฉพาะรายการที่ส่งมอบอุปกรณ์ไปแล้วเท่านั้น');

    const bItems = await trx('borrow_items').where({ borrow_request_id: id }).orderBy('asset_id').forUpdate();
    const itemMap = new Map<number, any>(bItems.map((b: any) => [b.id, b]));

    for (const input of d.items) {
      const target = itemMap.get(input.borrowItemId);
      if (!target) throw badRequest('ไม่พบรายการอุปกรณ์ในคำขอนี้');
      if (target.returned_at) throw conflict('อุปกรณ์บางรายการถูกรับคืนไปแล้ว');
    }

    const targetAssetIds = d.items.map((i) => itemMap.get(i.borrowItemId).asset_id).sort((a, b) => a - b);
    const lockedAssets = await trx('assets').whereIn('id', targetAssetIds).orderBy('id').forUpdate();
    const statusBefore = new Map<number, string>(lockedAssets.map((a: any) => [a.id, a.status]));

    const now = new Date();
    for (const input of d.items) {
      const bItem = itemMap.get(input.borrowItemId);
      const currentStatus = statusBefore.get(bItem.asset_id)!;
      // An asset under repair (or judged unrepairable) while on loan stays out of circulation after it is returned.
      const nextAssetStatus = input.damaged || currentStatus === 'repairing' ? 'repairing' : 'available';

      await trx('borrow_items').where({ id: bItem.id }).update({
        returned_at: now,
        received_by: req.user!.id,
        return_condition: input.returnCondition ?? (input.damaged ? 'ชำรุดหลังคืน' : 'สภาพปกติ'),
      });
      await trx('asset_assignments').where({ asset_id: bItem.asset_id }).whereNull('returned_at').update({
        returned_at: now,
      });
      await trx('assets').where({ id: bItem.asset_id }).update({
        current_employee_id: null,
        status: nextAssetStatus,
      });
      await trx('asset_status_history').insert({
        asset_id: bItem.asset_id,
        from_status: currentStatus,
        to_status: nextAssetStatus,
        note: `รับคืนจากการยืม (${row.request_no})${input.returnCondition ? `: ${input.returnCondition}` : ''}`,
        changed_by: req.user!.id,
      });
    }

    const remaining = await trx('borrow_items').where({ borrow_request_id: id }).whereNull('returned_at').count({ c: '*' }).first();
    const allReturned = Number(remaining?.c ?? 0) === 0;
    if (allReturned) {
      await trx('borrow_requests').where({ id }).update({ status: 'returned' });
    }
    await writeAudit(req, { action: 'RETURN', entity: 'borrow_request', entityId: id, newValues: { returnedItems: d.items, allReturned } }, trx);
  });

  return getBorrow(req, id);
}

