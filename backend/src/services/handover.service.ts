import { Request } from 'express';
import { z } from 'zod';
import { db } from '../db/knex';
import { PERMISSIONS as P, PermissionCode } from '../config/permissions';
import { badRequest, forbidden, notFound } from '../utils/errors';
import { writeAudit } from '../utils/audit';
import { currentYear } from '../utils/date';
import { nextRunningNo } from '../utils/sequence';
import { getAlertThresholds } from './asset.service';

type DocType = 'assignment' | 'borrow';

export const handoverIssueSchema = z
  .object({
    assignmentId: z.number().int().positive().optional(),
    borrowRequestId: z.number().int().positive().optional(),
  })
  .refine((d) => (d.assignmentId === undefined) !== (d.borrowRequestId === undefined), {
    message: 'กรุณาระบุรายการมอบหมายหรือใบยืมอย่างใดอย่างหนึ่ง',
  });

/** Same people who hand the equipment over: asset managers for assignments, borrow handlers for borrows. */
function assertAllowed(req: Request, type: DocType) {
  const needed: PermissionCode = type === 'assignment' ? P.ASSET_MANAGE : P.BORROW_HANDOVER;
  if (!req.user?.permissions.includes(needed)) throw forbidden();
}

/** Returns the document of this handover, giving it a number the first time. Reprinting keeps the same number. */
export async function issueHandoverDocument(req: Request, d: z.infer<typeof handoverIssueSchema>) {
  const type: DocType = d.assignmentId !== undefined ? 'assignment' : 'borrow';
  assertAllowed(req, type);

  const id = await db.transaction(async (trx) => {
    // Locking the parent row makes two simultaneous clicks share one document.
    if (type === 'assignment') {
      const row = await trx('asset_assignments').where({ id: d.assignmentId }).forUpdate().first();
      if (!row) throw notFound('ไม่พบรายการมอบหมายทรัพย์สิน');
      if (row.type !== 'permanent') throw badRequest('รายการนี้เป็นการยืม กรุณาออกใบส่งมอบจากเมนูยืม–คืน');
    } else {
      const row = await trx('borrow_requests').where({ id: d.borrowRequestId }).forUpdate().first();
      if (!row) throw notFound('ไม่พบคำขอยืมอุปกรณ์');
      if (row.status !== 'handed_over' && row.status !== 'returned') {
        throw badRequest('ออกใบส่งมอบได้หลังจากบันทึกส่งมอบอุปกรณ์แล้วเท่านั้น');
      }
    }

    const parent = type === 'assignment' ? { assignment_id: d.assignmentId } : { borrow_request_id: d.borrowRequestId };
    const existing = await trx('handover_documents').where(parent).first();
    if (existing) return existing.id as number;

    const docNo = await nextRunningNo(trx, {
      lock: 'handover', table: 'handover_documents', column: 'doc_no', prefix: `HO-${currentYear()}-`,
    });
    const [newId] = await trx('handover_documents').insert({
      doc_no: docNo, doc_type: type, ...parent, issued_by: req.user!.id, issued_at: new Date(),
    });
    await writeAudit(req, { action: 'CREATE', entity: 'handover_document', entityId: newId, newValues: { docNo, ...d } }, trx);
    return newId;
  });

  return getHandoverDocument(req, id);
}

const fullName = (alias: string, as: string) =>
  db.raw(`NULLIF(TRIM(CONCAT_WS(' ', ${alias}.first_name, ${alias}.last_name)), '') as ${as}`);

const itemColumns = [
  'a.asset_code as assetCode',
  'a.name',
  'c.name as categoryName',
  'a.brand',
  'a.model',
  'a.serial_number as serialNumber',
];

export async function getHandoverDocument(req: Request, id: number) {
  const doc = await db('handover_documents').where({ id }).first();
  if (!doc) throw notFound('ไม่พบใบส่งมอบ');
  assertAllowed(req, doc.doc_type);

  const parentTable = doc.doc_type === 'assignment' ? 'asset_assignments as p' : 'borrow_requests as p';
  const receiver = await db(parentTable)
    .join('employees as e', 'e.id', 'p.employee_id')
    .leftJoin('departments as d', 'd.id', 'e.department_id')
    .where('p.id', doc.assignment_id ?? doc.borrow_request_id)
    .select('e.employee_code as code', fullName('e', 'name'), 'e.position', 'd.name as departmentName', 'e.phone')
    .first();

  const giverColumns = ['gu.username as giverUsername', fullName('ge', 'giverName')];
  let items: any[];
  let borrow: any = null;
  if (doc.doc_type === 'assignment') {
    items = await db('asset_assignments as p')
      .join('assets as a', 'a.id', 'p.asset_id')
      .join('asset_categories as c', 'c.id', 'a.category_id')
      .leftJoin('users as gu', 'gu.id', 'p.assigned_by')
      .leftJoin('employees as ge', 'ge.id', 'gu.employee_id')
      .where('p.id', doc.assignment_id)
      .select(...itemColumns, 'p.note', 'p.assigned_at as handedOverAt', ...giverColumns);
  } else {
    items = await db('borrow_items as bi')
      .join('assets as a', 'a.id', 'bi.asset_id')
      .join('asset_categories as c', 'c.id', 'a.category_id')
      .leftJoin('users as gu', 'gu.id', 'bi.handed_over_by')
      .leftJoin('employees as ge', 'ge.id', 'gu.employee_id')
      .where('bi.borrow_request_id', doc.borrow_request_id)
      .orderBy('a.asset_code')
      .select(...itemColumns, 'bi.handed_over_at as handedOverAt', ...giverColumns);
    borrow = await db('borrow_requests')
      .where({ id: doc.borrow_request_id })
      .select('request_no as requestNo', 'reason', 'needed_date as neededDate', 'expected_return_date as expectedReturnDate')
      .first();
  }

  const first = items[0];
  return {
    id: doc.id,
    docNo: doc.doc_no,
    docType: doc.doc_type as DocType,
    issuedAt: doc.issued_at,
    companyName: (await getAlertThresholds()).companyName,
    handedOverAt: first?.handedOverAt ?? null,
    giverName: first?.giverName ?? first?.giverUsername ?? null,
    receiver,
    borrow,
    items: items.map(({ giverName: _n, giverUsername: _u, handedOverAt: _h, ...it }) => ({ ...it, note: it.note ?? null })),
  };
}
