import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { Request } from 'express';
import { z } from 'zod';
import { db } from '../db/knex';
import { PERMISSIONS as P } from '../config/permissions';
import { badRequest, forbidden } from '../utils/errors';
import { getAlertThresholds } from './asset.service';
import { optionalDate, todayIso, tzOffset, utcToLocal } from '../utils/date';
import { SALVAGE_VALUE, straightLine } from '../utils/depreciation';

/** SQL expression: the local calendar date of a UTC datetime column. */
const localDate = (column: string) => `DATE(CONVERT_TZ(${column}, '+00:00', '${tzOffset()}'))`;

export const REPORT_TYPES = ['assets', 'borrows', 'requisitions', 'repairs', 'depreciation', 'expenses', 'demand'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const reportQuerySchema = z.object({
  dateFrom: optionalDate().transform((v) => v ?? undefined),
  dateTo: optionalDate().transform((v) => v ?? undefined),
  categoryId: z.coerce.number().int().optional(),
  status: z.string().trim().max(30).optional().or(z.literal('')).transform((v) => v || undefined),
  repairType: z.enum(['in_house', 'external']).optional(),
  format: z.enum(['json', 'xlsx', 'pdf']).default('json'),
});

const ASSET_STATUS_TH: Record<string, string> = {
  available: 'พร้อมใช้งาน',
  in_use: 'กำลังใช้งาน',
  borrowed: 'ถูกยืม',
  repairing: 'กำลังซ่อม/ชำรุด',
  retired: 'ปลดระวางแล้ว',
  lost: 'สูญหาย',
};
const BORROW_STATUS_TH: Record<string, string> = {
  pending: 'รออนุมัติ',
  approved: 'อนุมัติแล้ว',
  rejected: 'ไม่อนุมัติ',
  cancelled: 'ยกเลิก',
  handed_over: 'กำลังยืม',
  returned: 'คืนแล้ว',
};
const REQ_STATUS_TH: Record<string, string> = {
  pending: 'รออนุมัติ',
  approved: 'อนุมัติแล้ว',
  rejected: 'ไม่อนุมัติ',
  cancelled: 'ยกเลิก',
  issued: 'จ่ายแล้ว',
};
const REPAIR_STATUS_TH: Record<string, string> = {
  pending_review: 'รอตรวจสอบ',
  in_progress: 'กำลังซ่อม',
  sent_external: 'ส่งซ่อมภายนอก',
  completed: 'ซ่อมเสร็จ',
  unrepairable: 'ซ่อมไม่ได้',
};

export interface ReportColumn {
  key: string;
  header: string;
  width: number;
  align?: 'left' | 'right';
}

export interface BuiltReport {
  title: string;
  companyName: string;
  filterText: string;
  columns: ReportColumn[];
  rows: Record<string, string | number>[];
  summary: { label: string; value: string }[];
}

const fmtMoney = (n: number | null | undefined) =>
  n == null ? '-' : Number(n).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function buildReport(req: Request, type: ReportType, q: z.infer<typeof reportQuerySchema>): Promise<BuiltReport> {
  const perms = new Set(req.user?.permissions ?? []);
  const showPrice = perms.has(P.ASSET_PRICE_READ);
  const showRepairCost = perms.has(P.REPAIR_COST_READ);
  const thresholds = await getAlertThresholds();

  const filterParts: string[] = [];
  if (q.dateFrom) filterParts.push(`ตั้งแต่ ${q.dateFrom}`);
  if (q.dateTo) filterParts.push(`ถึง ${q.dateTo}`);
  if (q.status) filterParts.push(`สถานะ: ${q.status}`);
  const filterText = filterParts.length ? filterParts.join(' | ') : 'ข้อมูลทั้งหมด';

  if (type === 'assets') {
    if (!perms.has(P.ASSET_READ)) throw forbidden();
    const qb = db('assets as a')
      .join('asset_categories as c', 'c.id', 'a.category_id')
      .leftJoin('departments as d', 'd.id', 'a.department_id')
      .leftJoin('locations as l', 'l.id', 'a.location_id')
      .leftJoin('employees as e', 'e.id', 'a.current_employee_id');

    if (q.dateFrom) qb.whereRaw(`COALESCE(a.purchase_date, ${localDate('a.created_at')}) >= ?`, [q.dateFrom]);
    if (q.dateTo) qb.whereRaw(`COALESCE(a.purchase_date, ${localDate('a.created_at')}) <= ?`, [q.dateTo]);
    if (q.categoryId) qb.where('a.category_id', q.categoryId);
    if (q.status) qb.where('a.status', q.status);

    const data = await qb
      .orderBy('a.asset_code')
      .select(
        'a.asset_code as assetCode',
        'a.name',
        'c.name as categoryName',
        'a.brand',
        'a.model',
        'a.serial_number as serialNumber',
        'a.purchase_date as purchaseDate',
        'a.purchase_price as purchasePrice',
        'a.warranty_end_date as warrantyEndDate',
        'a.useful_life_months as usefulLifeMonths',
        db.raw('DATE_ADD(a.purchase_date, INTERVAL a.useful_life_months MONTH) as endOfLifeDate'),
        'd.name as departmentName',
        'l.name as locationName',
        db.raw("NULLIF(TRIM(CONCAT_WS(' ', e.first_name, e.last_name)), '') as ownerName"),
        'a.status'
      );

    let totalValue = 0;
    const rows = data.map((r: any) => {
      if (showPrice && r.purchasePrice != null) totalValue += Number(r.purchasePrice);
      const out: Record<string, string | number> = {
        assetCode: r.assetCode,
        name: r.name,
        categoryName: r.categoryName,
        brandModel: [r.brand, r.model].filter(Boolean).join(' ') || '-',
        serialNumber: r.serialNumber ?? '-',
        purchaseDate: r.purchaseDate ?? '-',
        warrantyEndDate: r.warrantyEndDate ?? '-',
        endOfLifeDate: r.endOfLifeDate ?? '-',
        ownerName: r.ownerName ?? '-',
        locationName: [r.departmentName, r.locationName].filter(Boolean).join(' / ') || '-',
        status: ASSET_STATUS_TH[r.status] ?? r.status,
      };
      if (showPrice) out.purchasePrice = fmtMoney(r.purchasePrice);
      return out;
    });

    const columns: ReportColumn[] = [
      { key: 'assetCode', header: 'รหัสทรัพย์สิน', width: 16 },
      { key: 'name', header: 'ชื่อทรัพย์สิน', width: 24 },
      { key: 'categoryName', header: 'ประเภท', width: 15 },
      { key: 'brandModel', header: 'ยี่ห้อ / รุ่น', width: 18 },
      { key: 'serialNumber', header: 'Serial No.', width: 16 },
      { key: 'purchaseDate', header: 'วันที่ซื้อ', width: 13 },
      { key: 'warrantyEndDate', header: 'หมดประกัน', width: 13 },
      { key: 'endOfLifeDate', header: 'ครบอายุใช้งาน', width: 13 },
      { key: 'ownerName', header: 'ผู้ครอบครอง', width: 18 },
      { key: 'status', header: 'สถานะ', width: 15 },
      ...(showPrice ? [{ key: 'purchasePrice', header: 'ราคาซื้อ (บาท)', width: 16, align: 'right' as const }] : []),
    ];

    const summary = [{ label: 'จำนวนทรัพย์สินรวม', value: `${rows.length} รายการ` }];
    if (showPrice) summary.push({ label: 'มูลค่าซื้อรวม', value: `${fmtMoney(totalValue)} บาท` });

    return { title: 'รายงานทะเบียนทรัพย์สิน IT', companyName: thresholds.companyName, filterText, columns, rows, summary };
  }

  if (type === 'borrows') {
    if (!perms.has(P.BORROW_READ_ALL)) throw forbidden('บทบาทของคุณไม่มีสิทธิ์ดูรายงานการยืม–คืน');
    const qb = db('borrow_items as bi')
      .join('borrow_requests as br', 'br.id', 'bi.borrow_request_id')
      .join('employees as e', 'e.id', 'br.employee_id')
      .leftJoin('departments as d', 'd.id', 'e.department_id')
      .join('assets as a', 'a.id', 'bi.asset_id');

    if (q.dateFrom) qb.where('br.needed_date', '>=', q.dateFrom);
    if (q.dateTo) qb.where('br.needed_date', '<=', q.dateTo);
    if (q.status) qb.where('br.status', q.status);

    const data = await qb
      .orderBy('br.id', 'desc')
      .select(
        'br.request_no as requestNo',
        db.raw("CONCAT_WS(' ', e.first_name, e.last_name) as employeeName"),
        'd.name as departmentName',
        'a.asset_code as assetCode',
        'a.name as assetName',
        'br.needed_date as neededDate',
        'br.expected_return_date as expectedReturnDate',
        'bi.handed_over_at as handedOverAt',
        'bi.returned_at as returnedAt',
        'br.status'
      );

    const rows = data.map((r: any) => ({
      requestNo: r.requestNo,
      employeeName: r.employeeName,
      departmentName: r.departmentName ?? '-',
      assetCode: r.assetCode,
      assetName: r.assetName,
      neededDate: r.neededDate,
      handedOverAt: r.handedOverAt ? utcToLocal(String(r.handedOverAt)) : '-',
      returnedAt: r.returnedAt ? utcToLocal(String(r.returnedAt)) : '-',
      status: BORROW_STATUS_TH[r.status] ?? r.status,
    }));

    return {
      title: 'รายงานการยืม–คืนอุปกรณ์ IT',
      companyName: thresholds.companyName,
      filterText,
      columns: [
        { key: 'requestNo', header: 'เลขที่ใบยืม', width: 16 },
        { key: 'employeeName', header: 'ผู้ขอยืม', width: 20 },
        { key: 'departmentName', header: 'แผนก', width: 15 },
        { key: 'assetCode', header: 'รหัสอุปกรณ์', width: 16 },
        { key: 'assetName', header: 'ชื่ออุปกรณ์', width: 24 },
        { key: 'neededDate', header: 'วันที่ใช้', width: 13 },
        { key: 'handedOverAt', header: 'วันที่รับอุปกรณ์', width: 18 },
        { key: 'returnedAt', header: 'วันที่คืน', width: 18 },
        { key: 'status', header: 'สถานะ', width: 14 },
      ],
      rows,
      summary: [{ label: 'จำนวนรายการยืม–คืนรวม', value: `${rows.length} รายการ` }],
    };
  }

  if (type === 'requisitions') {
    if (!perms.has(P.REQUISITION_READ_ALL)) throw forbidden('บทบาทของคุณไม่มีสิทธิ์ดูรายงานการเบิกวัสดุ');
    const qb = db('requisition_items as ri')
      .join('requisition_requests as rr', 'rr.id', 'ri.requisition_request_id')
      .join('employees as e', 'e.id', 'rr.employee_id')
      .leftJoin('departments as d', 'd.id', 'e.department_id')
      .join('consumables as c', 'c.id', 'ri.consumable_id');

    if (q.dateFrom) qb.whereRaw(`${localDate('rr.created_at')} >= ?`, [q.dateFrom]);
    if (q.dateTo) qb.whereRaw(`${localDate('rr.created_at')} <= ?`, [q.dateTo]);
    if (q.status) qb.where('rr.status', q.status);

    const data = await qb
      .orderBy('rr.id', 'desc')
      .select(
        'rr.request_no as requestNo',
        db.raw(`${localDate('rr.created_at')} as requestDate`),
        db.raw("CONCAT_WS(' ', e.first_name, e.last_name) as employeeName"),
        'd.name as departmentName',
        'c.code as consumableCode',
        'c.name as consumableName',
        'c.unit',
        'ri.quantity_requested as quantityRequested',
        'ri.quantity_issued as quantityIssued',
        'rr.status'
      );

    let totalIssuedUnits = 0;
    const rows = data.map((r: any) => {
      if (r.quantityIssued != null) totalIssuedUnits += Number(r.quantityIssued);
      return {
        requestNo: r.requestNo,
        requestDate: r.requestDate,
        employeeName: r.employeeName,
        departmentName: r.departmentName ?? '-',
        consumableName: `${r.consumableCode} - ${r.consumableName}`,
        quantityRequested: `${r.quantityRequested} ${r.unit}`,
        quantityIssued: r.quantityIssued != null ? `${r.quantityIssued} ${r.unit}` : '-',
        status: REQ_STATUS_TH[r.status] ?? r.status,
      };
    });

    return {
      title: 'รายงานการเบิกวัสดุสิ้นเปลือง IT',
      companyName: thresholds.companyName,
      filterText,
      columns: [
        { key: 'requestNo', header: 'เลขที่ใบเบิก', width: 16 },
        { key: 'requestDate', header: 'วันที่ขอเบิก', width: 13 },
        { key: 'employeeName', header: 'ผู้ขอเบิก', width: 20 },
        { key: 'departmentName', header: 'แผนก', width: 15 },
        { key: 'consumableName', header: 'รายการวัสดุ', width: 26 },
        { key: 'quantityRequested', header: 'จำนวนขอ', width: 14, align: 'right' },
        { key: 'quantityIssued', header: 'จ่ายจริง', width: 14, align: 'right' },
        { key: 'status', header: 'สถานะ', width: 14 },
      ],
      rows,
      summary: [
        { label: 'รายการเบิกรวม', value: `${rows.length} รายการ` },
        { label: 'จำนวนหน่วยที่จ่ายจริงรวม', value: `${totalIssuedUnits.toLocaleString()} หน่วย` },
      ],
    };
  }

  if (type === 'repairs') {
    if (!perms.has(P.REPAIR_READ_ALL)) throw forbidden();
    const qb = db('repair_requests as r')
      .join('assets as a', 'a.id', 'r.asset_id')
      .join('employees as e', 'e.id', 'r.reported_by_employee_id')
      .leftJoin('vendors as v', 'v.id', 'r.vendor_id');

    if (q.dateFrom) qb.whereRaw(`${localDate('r.reported_at')} >= ?`, [q.dateFrom]);
    if (q.dateTo) qb.whereRaw(`${localDate('r.reported_at')} <= ?`, [q.dateTo]);
    if (q.status) qb.where('r.status', q.status);
    if (q.repairType) qb.where('r.repair_type', q.repairType);

    const data = await qb
      .orderBy('r.id', 'desc')
      .select(
        'r.repair_no as repairNo',
        db.raw(`${localDate('r.reported_at')} as reportedDate`),
        'a.asset_code as assetCode',
        'a.name as assetName',
        db.raw("CONCAT_WS(' ', e.first_name, e.last_name) as reportedByName"),
        'r.symptom',
        'r.repair_type as repairType',
        'v.name as vendorName',
        'r.cost',
        db.raw(`${localDate('r.completed_at')} as completedDate`),
        'r.status'
      );

    let totalCost = 0;
    const rows = data.map((r: any) => {
      if (showRepairCost && r.cost != null) totalCost += Number(r.cost);
      const out: Record<string, string | number> = {
        repairNo: r.repairNo,
        reportedDate: r.reportedDate,
        assetCode: r.assetCode,
        assetName: r.assetName,
        reportedByName: r.reportedByName,
        symptom: r.symptom,
        repairType: r.repairType === 'external' ? `ภายนอก (${r.vendorName ?? '-'})` : r.repairType === 'in_house' ? 'ซ่อมภายใน' : '-',
        completedDate: r.completedDate ?? '-',
        status: REPAIR_STATUS_TH[r.status] ?? r.status,
      };
      if (showRepairCost) out.cost = fmtMoney(r.cost);
      return out;
    });

    const columns: ReportColumn[] = [
      { key: 'repairNo', header: 'เลขที่ซ่อม', width: 15 },
      { key: 'reportedDate', header: 'วันที่แจ้ง', width: 13 },
      { key: 'assetCode', header: 'รหัสทรัพย์สิน', width: 15 },
      { key: 'assetName', header: 'ชื่อทรัพย์สิน', width: 22 },
      { key: 'reportedByName', header: 'ผู้แจ้ง', width: 18 },
      { key: 'symptom', header: 'อาการเสีย', width: 26 },
      { key: 'repairType', header: 'ประเภท / ร้านซ่อม', width: 20 },
      { key: 'completedDate', header: 'วันซ่อมเสร็จ', width: 13 },
      { key: 'status', header: 'สถานะ', width: 14 },
      ...(showRepairCost ? [{ key: 'cost', header: 'ค่าซ่อม (บาท)', width: 15, align: 'right' as const }] : []),
    ];

    const summary = [{ label: 'จำนวนใบแจ้งซ่อมรวม', value: `${rows.length} รายการ` }];
    if (showRepairCost) summary.push({ label: 'ค่าใช้จ่ายในการซ่อมรวม', value: `${fmtMoney(totalCost)} บาท` });

    return { title: 'รายงานประวัติและค่าใช้จ่ายการซ่อมบำรุง', companyName: thresholds.companyName, filterText, columns, rows, summary };
  }

  if (type === 'depreciation') {
    if (!perms.has(P.REPORT_FINANCE)) throw forbidden('บทบาทของคุณไม่มีสิทธิ์ดูรายงานการเงิน');
    const asOf = q.dateTo ?? todayIso();
    const qb = db('assets as a')
      .join('asset_categories as c', 'c.id', 'a.category_id')
      .leftJoin('asset_disposals as ad', 'ad.asset_id', 'a.id')
      // On the books at that date: already bought and not disposed of yet.
      .where((b) => b.whereNull('a.purchase_date').orWhere('a.purchase_date', '<=', asOf))
      .where((b) => b.whereNull('ad.disposal_date').orWhere('ad.disposal_date', '>', asOf));
    if (q.categoryId) qb.where('a.category_id', q.categoryId);

    const data = await qb
      .orderBy('a.asset_code')
      .select(
        'a.asset_code as assetCode',
        'a.name',
        'c.name as categoryName',
        'a.purchase_date as purchaseDate',
        'a.purchase_price as price',
        'a.useful_life_months as usefulLifeMonths',
        db.raw('DATE_ADD(a.purchase_date, INTERVAL a.useful_life_months MONTH) as endOfLifeDate')
      );

    const total = { price: 0, thisYear: 0, accumulated: 0, bookValue: 0 };
    let incomplete = 0;
    const rows = data.map((r: any) => {
      const row: Record<string, string | number> = {
        assetCode: r.assetCode,
        name: r.name,
        categoryName: r.categoryName,
        purchaseDate: r.purchaseDate ?? '-',
        usefulLifeMonths: r.usefulLifeMonths ?? '-',
        price: fmtMoney(r.price),
        thisYear: '-',
        accumulated: '-',
        bookValue: '-',
      };
      if (r.price == null || !r.purchaseDate || !r.usefulLifeMonths) {
        incomplete++;
        return row;
      }
      const price = Number(r.price);
      const dep = straightLine({ price, purchaseDate: r.purchaseDate, endOfLifeDate: r.endOfLifeDate, asOf });
      total.price += price;
      total.thisYear += dep.thisYear;
      total.accumulated += dep.accumulated;
      total.bookValue += dep.bookValue;
      return { ...row, thisYear: fmtMoney(dep.thisYear), accumulated: fmtMoney(dep.accumulated), bookValue: fmtMoney(dep.bookValue) };
    });

    return {
      title: 'รายงานค่าเสื่อมราคาทรัพย์สิน IT',
      companyName: thresholds.companyName,
      filterText: `ณ วันที่ ${asOf} | วิธีเส้นตรง คิดตามจำนวนวัน คงมูลค่าซาก ${SALVAGE_VALUE} บาท`,
      columns: [
        { key: 'assetCode', header: 'รหัสทรัพย์สิน', width: 15 },
        { key: 'name', header: 'ชื่อทรัพย์สิน', width: 26 },
        { key: 'categoryName', header: 'ประเภท', width: 15 },
        { key: 'purchaseDate', header: 'วันที่ซื้อ', width: 13 },
        { key: 'usefulLifeMonths', header: 'อายุ (เดือน)', width: 12, align: 'right' },
        { key: 'price', header: 'ราคาซื้อ (บาท)', width: 16, align: 'right' },
        { key: 'thisYear', header: `ค่าเสื่อมปี ${asOf.slice(0, 4)} (บาท)`, width: 16, align: 'right' },
        { key: 'accumulated', header: 'ค่าเสื่อมสะสม (บาท)', width: 16, align: 'right' },
        { key: 'bookValue', header: 'มูลค่าคงเหลือ (บาท)', width: 16, align: 'right' },
      ],
      rows,
      summary: [
        { label: 'จำนวนทรัพย์สิน', value: `${rows.length} รายการ` },
        { label: 'ราคาซื้อรวม', value: `${fmtMoney(total.price)} บาท` },
        { label: `ค่าเสื่อมปี ${asOf.slice(0, 4)} รวม`, value: `${fmtMoney(total.thisYear)} บาท` },
        { label: 'ค่าเสื่อมสะสมรวม', value: `${fmtMoney(total.accumulated)} บาท` },
        { label: 'มูลค่าคงเหลือรวม', value: `${fmtMoney(total.bookValue)} บาท` },
        ...(incomplete ? [{ label: 'คำนวณไม่ได้และไม่รวมในยอด (ขาดราคา วันที่ซื้อ หรืออายุใช้งาน)', value: `${incomplete} รายการ` }] : []),
      ],
    };
  }

  if (type === 'expenses') {
    if (!perms.has(P.REPORT_FINANCE)) throw forbidden('บทบาทของคุณไม่มีสิทธิ์ดูรายงานการเงิน');
    const purchases = db('assets as a').join('asset_categories as c', 'c.id', 'a.category_id').where('a.purchase_price', '>', 0);
    // A repair is dated when it was finished, or when it was reported while still open.
    const repairDate = localDate('COALESCE(r.completed_at, r.reported_at)');
    const repairs = db('repair_requests as r')
      .join('assets as a', 'a.id', 'r.asset_id')
      .join('asset_categories as c', 'c.id', 'a.category_id')
      .leftJoin('vendors as v', 'v.id', 'r.vendor_id')
      .where('r.cost', '>', 0);
    if (q.categoryId) {
      purchases.where('a.category_id', q.categoryId);
      repairs.where('a.category_id', q.categoryId);
    }

    const [bought, repaired] = await Promise.all([
      purchases.select('a.purchase_date as date', 'a.asset_code as assetCode', 'a.name', 'c.name as categoryName', 'a.purchase_price as amount'),
      repairs.select(
        db.raw(`${repairDate} as date`),
        'a.asset_code as assetCode',
        'a.name',
        'c.name as categoryName',
        'r.repair_no as repairNo',
        'v.name as vendorName',
        'r.cost as amount'
      ),
    ]);

    const filtered = !!(q.dateFrom || q.dateTo);
    const undated = bought.filter((r: any) => !r.date).length;
    const inRange = (r: any) => (r.date ? (!q.dateFrom || r.date >= q.dateFrom) && (!q.dateTo || r.date <= q.dateTo) : !filtered);
    const entries = [
      ...bought.map((r: any) => ({ ...r, kind: 'ซื้อทรัพย์สิน', detail: '-' })),
      ...repaired.map((r: any) => ({ ...r, kind: 'ซ่อมบำรุง', detail: [r.repairNo, r.vendorName].filter(Boolean).join(' / ') })),
    ]
      .filter(inRange)
      .sort((x, y) => (y.date ?? '').localeCompare(x.date ?? '') || x.assetCode.localeCompare(y.assetCode));

    const sum = (list: any[]) => list.reduce((acc, r) => acc + Number(r.amount), 0);
    const years = [...new Set(entries.filter((r) => r.date).map((r) => String(r.date).slice(0, 4)))].sort().reverse();
    const baht = (n: number) => `${fmtMoney(n)} บาท`;

    return {
      title: 'รายงานประวัติค่าใช้จ่าย IT',
      companyName: thresholds.companyName,
      filterText,
      columns: [
        { key: 'date', header: 'วันที่', width: 13 },
        { key: 'kind', header: 'ประเภทค่าใช้จ่าย', width: 16 },
        { key: 'assetCode', header: 'รหัสทรัพย์สิน', width: 16 },
        { key: 'name', header: 'ชื่อทรัพย์สิน', width: 28 },
        { key: 'categoryName', header: 'ประเภททรัพย์สิน', width: 16 },
        { key: 'detail', header: 'เลขที่ซ่อม / ร้านซ่อม', width: 24 },
        { key: 'amount', header: 'จำนวนเงิน (บาท)', width: 16, align: 'right' },
      ],
      rows: entries.map((r) => ({
        date: r.date ?? '-',
        kind: r.kind,
        assetCode: r.assetCode,
        name: r.name,
        categoryName: r.categoryName,
        detail: r.detail,
        amount: fmtMoney(r.amount),
      })),
      summary: [
        { label: 'ค่าซื้อทรัพย์สิน', value: baht(sum(entries.filter((r) => r.kind === 'ซื้อทรัพย์สิน'))) },
        { label: 'ค่าซ่อมบำรุง', value: baht(sum(entries.filter((r) => r.kind === 'ซ่อมบำรุง'))) },
        { label: 'ค่าใช้จ่ายรวม', value: baht(sum(entries)) },
        ...years.map((y) => ({ label: `รวมปี ${y}`, value: baht(sum(entries.filter((r) => r.date?.startsWith(y)))) })),
        ...(undated ? [{ label: filtered ? 'ไม่นับเพราะไม่ระบุวันที่ซื้อ' : 'ไม่ระบุวันที่ซื้อ (รวมในยอดรวม)', value: `${undated} รายการ` }] : []),
      ],
    };
  }

  if (type === 'demand') {
    // Built from every borrow and requisition, so it needs the right to read all of them.
    if (![P.ASSET_READ, P.BORROW_READ_ALL, P.REQUISITION_READ_ALL, P.CONSUMABLE_READ].every((p) => perms.has(p))) {
      throw forbidden('บทบาทของคุณไม่มีสิทธิ์ดูรายงานความต้องการอุปกรณ์');
    }
    /** Units requested in the chosen period (without cancelled requests) and units still waiting today. */
    const demandOf = (table: string, units: string, waiting: string[]) => {
      const inPeriod = ["r.status <> 'cancelled'"];
      const dates: string[] = [];
      if (q.dateFrom) { inPeriod.push(`${localDate('r.created_at')} >= ?`); dates.push(q.dateFrom); }
      if (q.dateTo) { inPeriod.push(`${localDate('r.created_at')} <= ?`); dates.push(q.dateTo); }
      return db(`${table} as r`).select(
        db.raw(`COALESCE(SUM(CASE WHEN ${inPeriod.join(' AND ')} THEN ${units} ELSE 0 END), 0) as requested`, dates),
        db.raw(`COALESCE(SUM(CASE WHEN r.status IN (?) THEN ${units} ELSE 0 END), 0) as waiting`, [waiting])
      );
    };
    const [assets, borrowed, consumables, requisitioned] = await Promise.all([
      db('assets as a')
        .join('asset_categories as c', 'c.id', 'a.category_id')
        .whereNot('a.status', 'retired')
        .select(
          'c.id as categoryId',
          'c.name as categoryName',
          'a.status',
          db.raw('DATE_ADD(a.purchase_date, INTERVAL a.useful_life_months MONTH) <= DATE_ADD(?, INTERVAL ? DAY) as nearEol', [todayIso(), thresholds.eolDays]),
          db.raw("EXISTS(SELECT 1 FROM repair_requests rr WHERE rr.asset_id = a.id AND rr.status = 'unrepairable') as unrepairable")
        ),
      demandOf('borrow_requests', '1', ['pending', 'approved'])
        .join('borrow_items as bi', 'bi.borrow_request_id', 'r.id')
        .join('assets as a', 'a.id', 'bi.asset_id')
        .join('asset_categories as c', 'c.id', 'a.category_id')
        .groupBy('c.id', 'c.name')
        .select('c.id as id', 'c.name as name'),
      db('consumables').where({ is_active: true }).select('id', 'code', 'name', 'unit', 'quantity_on_hand as onHand', 'reorder_level as reorderLevel'),
      demandOf('requisition_requests', 'ri.quantity_requested', ['pending', 'approved'])
        .join('requisition_items as ri', 'ri.requisition_request_id', 'r.id')
        .groupBy('ri.consumable_id')
        .select('ri.consumable_id as id'),
    ]);

    const groups = new Map<number, { name: string; total: number; available: number; lost: number; unrepairable: number; nearEol: number }>();
    const group = (id: number, name: string) => {
      if (!groups.has(id)) groups.set(id, { name, total: 0, available: 0, lost: 0, unrepairable: 0, nearEol: 0 });
      return groups.get(id)!;
    };
    for (const a of assets as any[]) {
      const g = group(a.categoryId, a.categoryName);
      if (a.status !== 'lost') g.total++;
      if (a.status === 'available') g.available++;
      // Each asset counts once, under its most pressing reason.
      if (a.status === 'lost') g.lost++;
      else if (a.unrepairable) g.unrepairable++;
      else if (a.nearEol) g.nearEol++;
    }
    for (const b of borrowed as any[]) group(b.id, b.name);

    const demandById = (list: any[]) => new Map<number, any>(list.map((d) => [d.id, d]));
    const borrowDemand = demandById(borrowed);
    const requisitionDemand = demandById(requisitioned);
    const reasons = (parts: [string, number][]) => parts.filter(([, n]) => n > 0).map(([label, n]) => `${label} ${n}`).join(', ') || '-';

    const equipmentRows = [...groups].map(([id, g]) => ({
      kind: 'อุปกรณ์',
      name: g.name,
      unit: 'เครื่อง/ชิ้น',
      total: g.total,
      ready: g.available,
      requested: Number(borrowDemand.get(id)?.requested ?? 0),
      waiting: Number(borrowDemand.get(id)?.waiting ?? 0),
      buy: g.lost + g.unrepairable + g.nearEol,
      reason: reasons([['สูญหาย', g.lost], ['ซ่อมไม่ได้', g.unrepairable], ['ครบ/ใกล้ครบอายุ', g.nearEol]]),
    }));
    const consumableRows = (consumables as any[]).map((c) => {
      const onHand = Number(c.onHand);
      const waiting = Number(requisitionDemand.get(c.id)?.waiting ?? 0);
      const left = onHand - waiting;
      const low = left <= Number(c.reorderLevel);
      return {
        kind: 'วัสดุ',
        name: `${c.code} - ${c.name}`,
        unit: c.unit,
        total: onHand,
        ready: onHand,
        requested: Number(requisitionDemand.get(c.id)?.requested ?? 0),
        waiting,
        buy: low ? Number(c.reorderLevel) - left + 1 : 0, // smallest purchase that lifts stock above the reorder level
        reason: low ? `หักที่รอจ่ายแล้วเหลือ ${left} (จุดเตือน ${c.reorderLevel})` : '-',
      };
    });
    const mostNeededFirst = (x: { buy: number; requested: number; name: string }, y: { buy: number; requested: number; name: string }) =>
      y.buy - x.buy || y.requested - x.requested || x.name.localeCompare(y.name, 'th');
    equipmentRows.sort(mostNeededFirst);
    consumableRows.sort(mostNeededFirst);

    return {
      title: 'รายงานภาพรวมความต้องการอุปกรณ์ IT',
      companyName: thresholds.companyName,
      filterText: `คำขอ: ${filterText} | จำนวนคงเหลือและที่ควรซื้อ: ณ ${todayIso()} (นับที่ใกล้ครบอายุภายใน ${thresholds.eolDays} วัน)`,
      columns: [
        { key: 'kind', header: 'กลุ่ม', width: 10 },
        { key: 'name', header: 'ประเภทอุปกรณ์ / วัสดุ', width: 30 },
        { key: 'unit', header: 'หน่วย', width: 12 },
        { key: 'total', header: 'มีอยู่', width: 10, align: 'right' },
        { key: 'ready', header: 'พร้อมใช้', width: 10, align: 'right' },
        { key: 'requested', header: 'จำนวนที่ขอ', width: 12, align: 'right' },
        { key: 'waiting', header: 'รอส่งมอบ/จ่าย', width: 14, align: 'right' },
        { key: 'buy', header: 'ควรซื้ออย่างน้อย', width: 15, align: 'right' },
        { key: 'reason', header: 'เหตุผล', width: 34 },
      ],
      rows: [...equipmentRows, ...consumableRows],
      summary: [
        { label: 'อุปกรณ์ที่ควรซื้อทดแทน', value: `${equipmentRows.reduce((n, r) => n + r.buy, 0)} เครื่อง/ชิ้น` },
        { label: 'วัสดุที่ควรซื้อเพิ่ม', value: `${consumableRows.filter((r) => r.buy > 0).length} รายการ` },
        { label: 'อุปกรณ์ที่ถูกขอยืม', value: `${equipmentRows.reduce((n, r) => n + r.requested, 0)} เครื่อง/ชิ้น` },
        { label: 'วัสดุที่ถูกขอเบิก', value: `${consumableRows.filter((r) => r.requested > 0).length} รายการ` },
      ],
    };
  }

  throw badRequest('ไม่พบประเภทรายงานที่ระบุ');
}

export async function renderExcel(rep: BuiltReport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Report');

  ws.addRow([rep.companyName]);
  ws.addRow([rep.title]);
  ws.addRow([`เงื่อนไข: ${rep.filterText} | ออกรายงานเมื่อ: ${utcToLocal(new Date().toISOString().slice(0, 19))} น.`]);
  ws.addRow([]);

  ws.getRow(1).font = { bold: true, size: 13 };
  ws.getRow(2).font = { bold: true, size: 12 };
  ws.getRow(3).font = { italic: true, size: 10 };

  const headerRow = ws.addRow(rep.columns.map((c) => c.header));
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  });

  rep.columns.forEach((c, idx) => {
    ws.getColumn(idx + 1).width = c.width;
  });

  for (const r of rep.rows) {
    const row = ws.addRow(rep.columns.map((c) => r[c.key] ?? ''));
    rep.columns.forEach((c, idx) => {
      if (c.align === 'right') row.getCell(idx + 1).alignment = { horizontal: 'right' };
    });
  }

  ws.addRow([]);
  for (const s of rep.summary) {
    const sr = ws.addRow([s.label, s.value]);
    sr.font = { bold: true };
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}

// Sarabun (SIL OFL) ships with the project, so PDFs look the same on Windows, Linux and Docker.
const FONT_DIR = path.join(__dirname, '..', '..', 'assets', 'fonts');
const fontFile = (custom: string | undefined, bundled: string) =>
  custom && fs.existsSync(custom) ? custom : path.join(FONT_DIR, bundled);

const thaiWords = new Intl.Segmenter('th', { granularity: 'word' });

/** Splits text into lines that fit `width`. Thai has no spaces between words, so break points come from Intl.Segmenter. */
function wrapText(doc: PDFKit.PDFDocument, text: string, width: number, maxLines = 6): string[] {
  const lines: string[] = [];
  let line = '';
  const push = () => { lines.push(line.trimEnd()); line = ''; };
  for (const paragraph of text.split(/\r?\n/)) {
    for (const { segment } of thaiWords.segment(paragraph)) {
      if (doc.widthOfString(line + segment) <= width) { line += segment; continue; }
      if (line.trim()) push();
      if (!segment.trim()) continue;
      if (doc.widthOfString(segment) <= width) { line = segment; continue; }
      for (const ch of segment.match(/\P{M}\p{M}*/gu) ?? [...segment]) { // a single word wider than the column
        if (line && doc.widthOfString(line + ch) > width) push();
        line += ch;
      }
    }
    push();
  }
  if (lines.length <= maxLines) return lines;
  let last = lines[maxLines - 1];
  while (last && doc.widthOfString(`${last}…`) > width) last = last.slice(0, -1);
  return [...lines.slice(0, maxLines - 1), `${last}…`];
}

export function renderPdf(rep: BuiltReport): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.registerFont('ThaiReg', fontFile(process.env.PDF_FONT_REGULAR, 'Sarabun-Regular.ttf'));
    doc.registerFont('ThaiBold', fontFile(process.env.PDF_FONT_BOLD, 'Sarabun-Bold.ttf'));

    const left = doc.page.margins.left;
    const pageWidth = doc.page.width - left - doc.page.margins.right;
    const bottom = doc.page.height - doc.page.margins.bottom;
    const totalWeight = rep.columns.reduce((acc, c) => acc + c.width, 0);
    const colWidths = rep.columns.map((c) => (c.width / totalWeight) * pageWidth);
    const LINE = 11;
    const PAD = 3;

    /** Draws one table row whose height follows its tallest cell. */
    const drawRow = (cells: string[][], background: string | null, color: string) => {
      const y = doc.y;
      const height = Math.max(...cells.map((c) => c.length)) * LINE + PAD * 2;
      if (background) doc.rect(left, y, pageWidth, height).fill(background);
      doc.fillColor(color);
      let x = left;
      cells.forEach((lines, i) => {
        lines.forEach((line, n) => {
          const offset = rep.columns[i].align === 'right' ? colWidths[i] - PAD - doc.widthOfString(line) : PAD;
          doc.text(line, x + offset, y + PAD + n * LINE, { lineBreak: false });
        });
        x += colWidths[i];
      });
      doc.x = left;
      doc.y = y + height;
    };

    const drawHeader = () => {
      doc.font('ThaiBold').fontSize(13).fillColor('#1e3a8a').text(rep.companyName, left);
      doc.font('ThaiBold').fontSize(11).fillColor('#0f172a').text(rep.title);
      doc.font('ThaiReg').fontSize(8.5).fillColor('#475569').text(`เงื่อนไข: ${rep.filterText}`);
      doc.moveDown(0.5);
      doc.font('ThaiBold').fontSize(8);
      drawRow(rep.columns.map((c, i) => wrapText(doc, c.header, colWidths[i] - PAD * 2)), '#1e3a8a', '#ffffff');
    };

    drawHeader();
    rep.rows.forEach((r, rowIdx) => {
      doc.font('ThaiReg').fontSize(7.5);
      const cells = rep.columns.map((c, i) => wrapText(doc, String(r[c.key] ?? '-'), colWidths[i] - PAD * 2));
      if (doc.y + Math.max(...cells.map((c) => c.length)) * LINE + PAD * 2 > bottom) {
        doc.addPage();
        drawHeader();
        doc.font('ThaiReg').fontSize(7.5);
      }
      drawRow(cells, rowIdx % 2 === 1 ? '#f1f5f9' : null, '#0f172a');
    });

    if (doc.y + 12 + rep.summary.length * 14 > bottom) doc.addPage();
    doc.moveDown(0.8);
    doc.font('ThaiBold').fontSize(9).fillColor('#0f172a');
    for (const s of rep.summary) doc.text(`${s.label}: ${s.value}`, left);

    doc.end();
  });
}
