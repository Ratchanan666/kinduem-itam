import { FormEvent, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDebounced, useFetch } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { Badge, Field, Modal, PageInfo, Pagination, TableState } from '../components/ui';

interface Employee {
  id: number; employeeCode: string; firstName: string; lastName: string; email: string | null; phone: string | null;
  departmentId: number | null; departmentName: string | null; position: string | null; status: 'active' | 'resigned' | 'on_leave'; userId: number | null;
}
interface Dept { id: number; name: string }
interface ListRes { items: Employee[]; pagination: PageInfo }

const STATUS_LABEL = { active: 'ทำงาน', resigned: 'ลาออก', on_leave: 'ลาพัก' } as const;
const STATUS_TONE = { active: 'green', resigned: 'red', on_leave: 'amber' } as const;

export default function EmployeesPage() {
  const { can } = useAuth();
  const manage = can('employee.manage');
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [status, setStatus] = useState('');
  const [dept, setDept] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Employee | 'new' | null>(null);
  const [importing, setImporting] = useState(false);

  const depts = useFetch(() => api<{ items: Dept[] }>('/departments'), []);
  const list = useFetch(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (q) p.set('search', q);
    if (status) p.set('status', status);
    if (dept) p.set('departmentId', dept);
    return api<ListRes>(`/employees?${p}`);
  }, [q, status, dept, page]);

  const rows = list.data?.items ?? [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">จัดการพนักงาน (Personnel)</h2>
        {manage && (
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => setImporting(true)}>นำเข้าจาก Excel</button>
            <button className="btn-primary" onClick={() => setEditing('new')}>+ เพิ่มพนักงาน</button>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <input className="input max-w-xs" placeholder="ค้นหา รหัส / ชื่อ / อีเมล" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <select className="input max-w-[11rem]" value={dept} onChange={(e) => { setDept(e.target.value); setPage(1); }}>
          <option value="">ทุกแผนก</option>
          {depts.data?.items.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select className="input max-w-[10rem]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">ทุกสถานะ</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full">
          <thead className="bg-slate-50"><tr>
            <th className="th">รหัส</th><th className="th">ชื่อ-นามสกุล</th><th className="th">แผนก</th><th className="th">ตำแหน่ง</th>
            <th className="th">สถานะ</th><th className="th">บัญชีผู้ใช้</th>{manage && <th className="th" />}
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            <TableState loading={list.loading} error={list.error} empty={rows.length === 0} cols={7} />
            {!list.loading && rows.map((e) => (
              <tr key={e.id} className="hover:bg-slate-50">
                <td className="td font-mono">{e.employeeCode}</td>
                <td className="td">{e.firstName} {e.lastName}<div className="text-xs text-slate-500">{e.email}</div></td>
                <td className="td">{e.departmentName ?? '-'}</td>
                <td className="td">{e.position ?? '-'}</td>
                <td className="td"><Badge tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge></td>
                <td className="td">{e.userId ? 'มี' : '-'}</td>
                {manage && <td className="td text-right"><button className="btn-secondary" onClick={() => setEditing(e)}>แก้ไข</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
        {list.data && <Pagination info={list.data.pagination} onPage={setPage} />}
      </div>
      {editing && <EmployeeForm employee={editing === 'new' ? null : editing} depts={depts.data?.items ?? []} onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); list.reload(); }} />}
      {importing && <ImportModal onClose={() => setImporting(false)} onDone={() => { list.reload(); depts.reload(); }} />}
    </div>
  );
}

function EmployeeForm({ employee, depts, onClose, onSaved }: { employee: Employee | null; depts: Dept[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    employeeCode: employee?.employeeCode ?? '', firstName: employee?.firstName ?? '', lastName: employee?.lastName ?? '',
    email: employee?.email ?? '', phone: employee?.phone ?? '', position: employee?.position ?? '',
    departmentId: employee?.departmentId ? String(employee.departmentId) : '', status: employee?.status ?? 'active',
  });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const local: Record<string, string> = {};
    if (!f.employeeCode.trim()) local.employeeCode = 'กรุณากรอกรหัสพนักงาน';
    if (!f.firstName.trim()) local.firstName = 'กรุณากรอกชื่อ';
    if (!f.lastName.trim()) local.lastName = 'กรุณากรอกนามสกุล';
    if (f.email && !/^\S+@\S+\.\S+$/.test(f.email)) local.email = 'รูปแบบอีเมลไม่ถูกต้อง';
    setErrs(local);
    setFormErr('');
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      await api(employee ? `/employees/${employee.id}` : '/employees', {
        method: employee ? 'PUT' : 'POST',
        body: { ...f, departmentId: f.departmentId ? Number(f.departmentId) : null, email: f.email || null },
      });
      toast('success', employee ? 'บันทึกการแก้ไขแล้ว' : 'เพิ่มพนักงานแล้ว');
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.details) setErrs(Object.fromEntries(e.details.map((d) => [d.field, d.message])));
      setFormErr(e instanceof ApiError ? e.message : 'บันทึกไม่สำเร็จ');
    } finally { setBusy(false); }
  }

  return (
    <Modal title={employee ? 'แก้ไขพนักงาน' : 'เพิ่มพนักงาน'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {formErr && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formErr}</div>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="รหัสพนักงาน *" error={errs.employeeCode}><input className="input" value={f.employeeCode} onChange={set('employeeCode')} /></Field>
          <Field label="สถานะ"><select className="input" value={f.status} onChange={set('status')}>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="ชื่อ *" error={errs.firstName}><input className="input" value={f.firstName} onChange={set('firstName')} /></Field>
          <Field label="นามสกุล *" error={errs.lastName}><input className="input" value={f.lastName} onChange={set('lastName')} /></Field>
          <Field label="แผนก"><select className="input" value={f.departmentId} onChange={set('departmentId')}>
            <option value="">- ไม่ระบุ -</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
          <Field label="ตำแหน่ง"><input className="input" value={f.position} onChange={set('position')} /></Field>
          <Field label="อีเมล" error={errs.email}><input className="input" value={f.email} onChange={set('email')} /></Field>
          <Field label="โทรศัพท์"><input className="input" value={f.phone} onChange={set('phone')} /></Field>
        </div>
        {employee && f.status === 'resigned' && employee.status !== 'resigned' && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">การตั้งสถานะลาออกจะระงับบัญชีผู้ใช้ที่ผูกกับพนักงานคนนี้โดยอัตโนมัติ</p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'บันทึก'}</button>
        </div>
      </form>
    </Modal>
  );
}

interface ImportResult {
  committed: boolean;
  summary: { total: number; valid: number; invalid: number; newDepartments: string[] };
  rows: { row: number; employeeCode: string; name: string; status: 'ok' | 'error'; errors: string[] }[];
}

function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function send(commit: boolean) {
    if (!file) return;
    setBusy(true); setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await api<ImportResult>(`/employees/import?commit=${commit}`, { method: 'POST', body: fd });
      setResult(r);
      if (commit) { toast('success', `นำเข้าสำเร็จ ${r.summary.valid} รายการ`); onDone(); }
    } catch (e) { setError(e instanceof ApiError ? e.message : 'เกิดข้อผิดพลาด'); }
    finally { setBusy(false); }
  }

  async function template() {
    try {
      const blob = await api<Blob>('/employees/import/template');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'employee_import_template.xlsx'; a.click();
      URL.revokeObjectURL(url);
    } catch { toast('error', 'ดาวน์โหลดแม่แบบไม่สำเร็จ'); }
  }

  return (
    <Modal title="นำเข้าพนักงานจากไฟล์ Excel" onClose={onClose} wide>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600">ไฟล์ .xlsx แถวแรกเป็นหัวตาราง ต้องมีคอลัมน์ รหัสพนักงาน, ชื่อ, นามสกุล (ไม่บังคับ: แผนก ตำแหน่ง อีเมล โทรศัพท์ สถานะ) ระบบจะตรวจสอบก่อน แล้วนำเข้าเฉพาะแถวที่ถูกต้อง รหัสที่ซ้ำกับระบบจะไม่ถูกเขียนทับ
          {' '}<button className="text-brand-600 underline" onClick={template}>ดาวน์โหลดแม่แบบ</button></p>
        {error && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{error}</div>}
        {!result?.committed && (
          <div className="flex items-center gap-2">
            <input type="file" accept=".xlsx" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); setError(''); }} />
            <button className="btn-secondary" disabled={!file || busy} onClick={() => send(false)}>{busy && !result ? 'กำลังตรวจสอบ...' : 'ตรวจสอบไฟล์'}</button>
          </div>
        )}
        {result && (
          <>
            <div className="flex flex-wrap gap-3">
              <Badge tone="slate">ทั้งหมด {result.summary.total}</Badge>
              <Badge tone="green">{result.committed ? 'นำเข้าแล้ว' : 'พร้อมนำเข้า'} {result.summary.valid}</Badge>
              <Badge tone="red">ไม่ผ่าน {result.summary.invalid}</Badge>
            </div>
            {result.summary.newDepartments.length > 0 && !result.committed && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">จะสร้างแผนกใหม่: {result.summary.newDepartments.join(', ')}</p>
            )}
            <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200">
              <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">แถว</th><th className="th">รหัส</th><th className="th">ชื่อ</th><th className="th">ผลตรวจ</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {result.rows.map((r) => (
                    <tr key={r.row}><td className="td">{r.row}</td><td className="td">{r.employeeCode}</td><td className="td">{r.name}</td>
                      <td className="td">{r.status === 'ok' ? <span className="text-green-700">ผ่าน</span> : <span className="text-red-700">{r.errors.join(' / ')}</span>}</td></tr>
                  ))}
                </tbody></table>
            </div>
          </>
        )}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>{result?.committed ? 'ปิด' : 'ยกเลิก'}</button>
          {result && !result.committed && (
            <button className="btn-primary" disabled={busy || result.summary.valid === 0} onClick={() => send(true)}>
              {busy ? 'กำลังนำเข้า...' : `นำเข้า ${result.summary.valid} รายการ`}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

