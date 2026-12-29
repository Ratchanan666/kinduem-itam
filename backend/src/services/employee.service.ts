import ExcelJS from 'exceljs';
import { z } from 'zod';
import { Request } from 'express';
import { db } from '../db/knex';
import { badRequest, conflict, notFound } from '../utils/errors';
import { writeAudit } from '../utils/audit';
import { escapeLike, pageResult, paginationSchema } from '../utils/pagination';

const STATUS = ['active', 'resigned', 'on_leave'] as const;
const optStr = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));

export const employeeSchema = z.object({
  employeeCode: z.string().trim().min(1, 'กรุณากรอกรหัสพนักงาน').max(30),
  firstName: z.string().trim().min(1, 'กรุณากรอกชื่อ').max(100),
  lastName: z.string().trim().min(1, 'กรุณากรอกนามสกุล').max(100),
  email: z.string().trim().max(150).email('รูปแบบอีเมลไม่ถูกต้อง').optional().nullable().or(z.literal('')).transform((v) => (v ? v.toLowerCase() : null)),
  phone: optStr(30),
  departmentId: z.number().int().nullable().optional().transform((v) => v ?? null),
  position: optStr(120),
  status: z.enum(STATUS).default('active'),
});
export type EmployeeInput = z.infer<typeof employeeSchema>;

export const employeeListQuery = paginationSchema.extend({
  status: z.enum(STATUS).optional(),
  departmentId: z.coerce.number().int().optional(),
  hasAccount: z.enum(['true', 'false']).optional(),
});

const selectQuery = () =>
  db('employees as e').leftJoin('departments as d', 'd.id', 'e.department_id').leftJoin('users as u', 'u.employee_id', 'e.id')
    .select('e.id', 'e.employee_code as employeeCode', 'e.first_name as firstName', 'e.last_name as lastName', 'e.email', 'e.phone',
      'e.department_id as departmentId', 'd.name as departmentName', 'e.position', 'e.status', 'u.id as userId');

export async function listEmployees(q: z.infer<typeof employeeListQuery>) {
  const qb = selectQuery();
  if (q.search) {
    const s = `%${escapeLike(q.search)}%`;
    qb.where((b) => b.whereRaw('e.employee_code LIKE ?', [s]).orWhereRaw("CONCAT(e.first_name,' ',e.last_name) LIKE ?", [s]).orWhereRaw('e.email LIKE ?', [s]));
  }
  if (q.status) qb.where('e.status', q.status);
  if (q.departmentId) qb.where('e.department_id', q.departmentId);
  if (q.hasAccount === 'true') qb.whereNotNull('u.id');
  if (q.hasAccount === 'false') qb.whereNull('u.id');
  const [{ total }] = await qb.clone().clearSelect().count({ total: '*' });
  const items = await qb.orderBy('e.employee_code').limit(q.pageSize).offset((q.page - 1) * q.pageSize);
  return pageResult(items, Number(total), q.page, q.pageSize);
}

export async function getEmployee(id: number) {
  const e = await selectQuery().where('e.id', id).first();
  if (!e) throw notFound('ไม่พบพนักงาน');
  return e;
}

async function checkDepartment(id: number | null) {
  if (id && !(await db('departments').where({ id, is_active: true }).first())) throw badRequest('ไม่พบแผนกที่เลือก');
}

export async function createEmployee(req: Request, d: EmployeeInput) {
  await checkDepartment(d.departmentId);
  if (await db('employees').where({ employee_code: d.employeeCode }).first()) throw conflict('รหัสพนักงานนี้มีอยู่แล้ว');
  if (d.email && (await db('employees').where({ email: d.email }).first())) throw conflict('อีเมลนี้ถูกใช้กับพนักงานคนอื่นแล้ว');
  const id = await db.transaction(async (trx) => {
    const [newId] = await trx('employees').insert({
      employee_code: d.employeeCode, first_name: d.firstName, last_name: d.lastName, email: d.email, phone: d.phone,
      department_id: d.departmentId, position: d.position, status: d.status,
    });
    await writeAudit(req, { action: 'CREATE', entity: 'employee', entityId: newId, newValues: d }, trx);
    return newId;
  });
  return getEmployee(id);
}

export async function updateEmployee(req: Request, id: number, d: EmployeeInput) {
  await db.transaction(async (trx) => {
    const cur = await trx('employees').where({ id }).forUpdate().first();
    if (!cur) throw notFound('ไม่พบพนักงาน');
    if (d.departmentId !== cur.department_id) await checkDepartment(d.departmentId);
    if (await trx('employees').where({ employee_code: d.employeeCode }).whereNot({ id }).first()) throw conflict('รหัสพนักงานนี้มีอยู่แล้ว');
    if (d.email && (await trx('employees').where({ email: d.email }).whereNot({ id }).first())) throw conflict('อีเมลนี้ถูกใช้กับพนักงานคนอื่นแล้ว');
    if (d.status === 'resigned' && cur.status !== 'resigned') {
      const holding = await trx('asset_assignments').where({ employee_id: id }).whereNull('returned_at').count({ c: '*' }).first();
      if (Number(holding?.c) > 0) throw badRequest('พนักงานยังครอบครองทรัพย์สินอยู่ กรุณารับคืนก่อนเปลี่ยนสถานะเป็นลาออก');
      // resigned staff must not keep system access
      const linked = await trx('users').where({ employee_id: id }).first();
      if (linked) {
        await trx('users').where({ id: linked.id }).update({ is_active: false });
        await trx('refresh_tokens').where({ user_id: linked.id }).whereNull('revoked_at').update({ revoked_at: new Date() });
        await writeAudit(req, { action: 'DEACTIVATE_ON_RESIGN', entity: 'user', entityId: linked.id }, trx);
      }
    }
    await trx('employees').where({ id }).update({
      employee_code: d.employeeCode, first_name: d.firstName, last_name: d.lastName, email: d.email, phone: d.phone,
      department_id: d.departmentId, position: d.position, status: d.status,
    });
    await writeAudit(req, { action: 'UPDATE', entity: 'employee', entityId: id, oldValues: cur, newValues: d }, trx);
  });
  return getEmployee(id);
}

// ---------------- Own profile ----------------
/** Contact details only: name, department and position stay under the administrator's control. */
export const ownProfileSchema = employeeSchema.pick({ email: true, phone: true });

export const getOwnProfile = async (req: Request) => ({
  employee: req.user!.employeeId ? await getEmployee(req.user!.employeeId) : null,
});

export async function updateOwnProfile(req: Request, d: z.infer<typeof ownProfileSchema>) {
  const id = req.user!.employeeId;
  if (!id) throw badRequest('บัญชีผู้ใช้นี้ยังไม่ได้ผูกกับข้อมูลพนักงาน กรุณาติดต่อผู้ดูแลระบบ');
  await db.transaction(async (trx) => {
    const cur = await trx('employees').where({ id }).forUpdate().first();
    if (d.email && (await trx('employees').where({ email: d.email }).whereNot({ id }).first())) throw conflict('อีเมลนี้ถูกใช้กับพนักงานคนอื่นแล้ว');
    await trx('employees').where({ id }).update({ email: d.email, phone: d.phone });
    await writeAudit(req, { action: 'UPDATE_PROFILE', entity: 'employee', entityId: id, oldValues: { email: cur.email, phone: cur.phone }, newValues: d }, trx);
  });
  return getOwnProfile(req);
}

// ---------------- Excel import ----------------
const HEADERS: Record<string, string> = {
  employee_code: 'employeeCode', 'รหัสพนักงาน': 'employeeCode', 'รหัส': 'employeeCode',
  first_name: 'firstName', 'ชื่อ': 'firstName',
  last_name: 'lastName', 'นามสกุล': 'lastName',
  department: 'department', 'แผนก': 'department',
  position: 'position', 'ตำแหน่ง': 'position',
  email: 'email', 'อีเมล': 'email',
  phone: 'phone', 'โทรศัพท์': 'phone', 'เบอร์โทร': 'phone',
  status: 'status', 'สถานะ': 'status',
};
const STATUS_MAP: Record<string, (typeof STATUS)[number]> = {
  active: 'active', 'ทำงาน': 'active', 'ปกติ': 'active', 'ปฏิบัติงาน': 'active',
  resigned: 'resigned', 'ลาออก': 'resigned',
  on_leave: 'on_leave', 'ลาพัก': 'on_leave', 'พักงาน': 'on_leave',
};
export const MAX_IMPORT_ROWS = 5000;

function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return '';
  if (typeof v === 'object') {
    const o = v as any;
    if (o.text != null) return String(o.text).trim(); // hyperlink
    if (o.result != null) return String(o.result).trim(); // formula
    if (o.richText) return o.richText.map((r: any) => r.text).join('').trim();
    if (v instanceof Date) return v.toISOString();
  }
  return String(v).trim();
}

export interface ImportRow { row: number; employeeCode: string; name: string; status: 'ok' | 'error'; errors: string[]; newDepartment?: string }

export async function processImport(req: Request, buffer: Buffer, filename: string, commit: boolean) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as any);
  } catch {
    throw badRequest('ไม่สามารถอ่านไฟล์ได้ กรุณาใช้ไฟล์ Excel (.xlsx)');
  }
  const ws = wb.worksheets[0];
  if (!ws) throw badRequest('ไม่พบข้อมูลในไฟล์');

  const colMap: Record<number, string> = {};
  ws.getRow(1).eachCell((cell, col) => {
    const key = HEADERS[cellText(cell.value).toLowerCase()];
    if (key) colMap[col] = key;
  });
  const found = new Set(Object.values(colMap));
  const missing = ['employeeCode', 'firstName', 'lastName'].filter((k) => !found.has(k));
  if (missing.length) throw badRequest('หัวตารางไม่ครบ ต้องมีคอลัมน์: รหัสพนักงาน, ชื่อ, นามสกุล (แถวแรกของไฟล์)');
  if (ws.rowCount - 1 > MAX_IMPORT_ROWS) throw badRequest(`นำเข้าได้สูงสุด ${MAX_IMPORT_ROWS} แถวต่อไฟล์`);

  const raw: { row: number; data: Record<string, string> }[] = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const data: Record<string, string> = {};
    for (const [col, key] of Object.entries(colMap)) data[key] = cellText(row.getCell(Number(col)).value);
    if (Object.values(data).some((v) => v)) raw.push({ row: n, data });
  });
  if (raw.length === 0) throw badRequest('ไม่พบข้อมูลในไฟล์');

  const codes = raw.map((r) => r.data.employeeCode).filter(Boolean);
  const emails = raw.map((r) => (r.data.email ?? '').toLowerCase()).filter(Boolean);
  const existingCodes = new Set<string>((await db('employees').whereIn('employee_code', codes).pluck('employee_code')).map((c: string) => c.toLowerCase()));
  const existingEmails = new Set<string>((await db('employees').whereIn('email', emails).pluck('email')).map((c: string) => c.toLowerCase()));
  const depts = new Map<string, number>((await db('departments').select('id', 'name')).map((d: any) => [d.name.toLowerCase(), d.id]));

  const seenCodes = new Set<string>();
  const seenEmails = new Set<string>();
  const results: ImportRow[] = [];
  const valid: { input: EmployeeInput; department: string | null }[] = [];

  for (const { row, data } of raw) {
    const errors: string[] = [];
    const statusRaw = (data.status ?? '').toLowerCase();
    const status = statusRaw ? STATUS_MAP[statusRaw] : 'active';
    if (!status) errors.push(`สถานะไม่ถูกต้อง: ${data.status}`);
    const parsed = employeeSchema.safeParse({
      employeeCode: data.employeeCode ?? '', firstName: data.firstName ?? '', lastName: data.lastName ?? '',
      email: data.email ?? '', phone: data.phone ?? '', position: data.position ?? '', departmentId: null, status: status ?? 'active',
    });
    if (!parsed.success) errors.push(...parsed.error.issues.map((i) => i.message));
    const code = (data.employeeCode ?? '').toLowerCase();
    if (code) {
      if (existingCodes.has(code)) errors.push('รหัสพนักงานซ้ำกับที่มีในระบบ');
      if (seenCodes.has(code)) errors.push('รหัสพนักงานซ้ำในไฟล์');
      seenCodes.add(code);
    }
    const email = (data.email ?? '').toLowerCase();
    if (email) {
      if (existingEmails.has(email)) errors.push('อีเมลซ้ำกับที่มีในระบบ');
      if (seenEmails.has(email)) errors.push('อีเมลซ้ำในไฟล์');
      seenEmails.add(email);
    }
    const dept = data.department || null;
    results.push({
      row, employeeCode: data.employeeCode ?? '', name: `${data.firstName ?? ''} ${data.lastName ?? ''}`.trim(),
      status: errors.length ? 'error' : 'ok', errors,
      newDepartment: dept && !depts.has(dept.toLowerCase()) ? dept : undefined,
    });
    if (!errors.length && parsed.success) valid.push({ input: parsed.data, department: dept });
  }

  const summary = {
    total: results.length, valid: valid.length, invalid: results.length - valid.length,
    newDepartments: [...new Set(results.map((r) => r.newDepartment).filter(Boolean))] as string[],
  };
  if (!commit) return { committed: false, summary, rows: results };

  await db.transaction(async (trx) => {
    for (const name of summary.newDepartments) {
      await trx('departments').insert({ name }).onConflict('name').ignore();
    }
    const dm = new Map<string, number>((await trx('departments').select('id', 'name')).map((d: any) => [d.name.toLowerCase(), d.id]));
    for (const v of valid) {
      await trx('employees').insert({
        employee_code: v.input.employeeCode, first_name: v.input.firstName, last_name: v.input.lastName, email: v.input.email,
        phone: v.input.phone, position: v.input.position, status: v.input.status,
        department_id: v.department ? dm.get(v.department.toLowerCase()) ?? null : null,
      });
    }
    await trx('import_batches').insert({
      type: 'employees', filename: filename.slice(0, 255), total_rows: summary.total, success_rows: summary.valid, failed_rows: summary.invalid,
      errors: JSON.stringify(results.filter((r) => r.status === 'error').slice(0, 200)), created_by: req.user!.id,
    });
    await writeAudit(req, { action: 'IMPORT', entity: 'employee', newValues: { filename, success: summary.valid, failed: summary.invalid } }, trx);
  });
  return { committed: true, summary, rows: results };
}

export async function buildTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Employees');
  ws.columns = [
    { header: 'รหัสพนักงาน', key: 'a', width: 16 }, { header: 'ชื่อ', key: 'b', width: 18 }, { header: 'นามสกุล', key: 'c', width: 18 },
    { header: 'แผนก', key: 'd', width: 18 }, { header: 'ตำแหน่ง', key: 'e', width: 22 }, { header: 'อีเมล', key: 'f', width: 26 },
    { header: 'โทรศัพท์', key: 'g', width: 16 }, { header: 'สถานะ', key: 'h', width: 12 },
  ];
  ws.addRow(['E0001', 'สมชาย', 'ใจดี', 'IT', 'เจ้าหน้าที่ IT', 'somchai@example.com', '0812345678', 'ทำงาน']);
  ws.getRow(1).font = { bold: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ---------------- departments ----------------
export const departmentSchema = z.object({ name: z.string().trim().min(1, 'กรุณากรอกชื่อแผนก').max(120) });
export const listDepartments = () => db('departments').where({ is_active: true }).select('id', 'name').orderBy('name');
export async function createDepartment(req: Request, name: string) {
  if (await db('departments').where({ name }).first()) throw conflict('มีแผนกนี้อยู่แล้ว');
  const [id] = await db('departments').insert({ name });
  await writeAudit(req, { action: 'CREATE', entity: 'department', entityId: id, newValues: { name } });
  return { id, name };
}

