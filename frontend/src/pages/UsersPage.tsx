import { FormEvent, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDebounced, useFetch } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { EmployeePicker } from '../components/EmployeePicker';
import { Badge, ConfirmDialog, Field, Modal, PageInfo, Pagination, TableState } from '../components/ui';

interface User {
  id: number; username: string; isActive: boolean; mustChangePassword: boolean; lastLoginAt: string | null;
  roleId: number; roleName: string; roleCode: string; employeeId: number | null; employeeName: string | null; employeeCode: string | null;
}
interface Role { id: number; code: string; name: string }

export default function UsersPage() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [roleId, setRoleId] = useState('');
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<{ type: 'create' } | { type: 'edit' | 'reset' | 'toggle'; user: User } | null>(null);
  const [busy, setBusy] = useState(false);

  const roles = useFetch(() => api<{ items: Role[] }>('/users/roles'), []);
  const list = useFetch(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (q) p.set('search', q);
    if (roleId) p.set('roleId', roleId);
    return api<{ items: User[]; pagination: PageInfo }>(`/users?${p}`);
  }, [q, roleId, page]);
  const rows = list.data?.items ?? [];

  async function toggle(u: User) {
    setBusy(true);
    try {
      await api(`/users/${u.id}`, { method: 'PATCH', body: { isActive: !u.isActive } });
      toast('success', u.isActive ? 'ระงับบัญชีแล้ว' : 'เปิดใช้งานบัญชีแล้ว');
      setModal(null); list.reload();
    } catch (e) { toast('error', e instanceof ApiError ? e.message : 'ดำเนินการไม่สำเร็จ'); setModal(null); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">จัดการผู้ใช้งาน (User Management)</h2>
        <button className="btn-primary" onClick={() => setModal({ type: 'create' })}>+ เพิ่มผู้ใช้งาน</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <input className="input max-w-xs" placeholder="ค้นหา ชื่อผู้ใช้ / ชื่อพนักงาน" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <select className="input max-w-[12rem]" value={roleId} onChange={(e) => { setRoleId(e.target.value); setPage(1); }}>
          <option value="">ทุกบทบาท</option>
          {roles.data?.items.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full">
          <thead className="bg-slate-50"><tr><th className="th">ชื่อผู้ใช้</th><th className="th">พนักงาน</th><th className="th">บทบาท</th><th className="th">สถานะ</th><th className="th">เข้าสู่ระบบล่าสุด</th><th className="th" /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            <TableState loading={list.loading} error={list.error} empty={rows.length === 0} cols={6} />
            {!list.loading && rows.map((u) => (
              <tr key={u.id} className="hover:bg-slate-50">
                <td className="td font-medium">{u.username}</td>
                <td className="td">{u.employeeName ? `${u.employeeName} (${u.employeeCode})` : '-'}</td>
                <td className="td">{u.roleName}</td>
                <td className="td"><Badge tone={u.isActive ? 'green' : 'red'}>{u.isActive ? 'ใช้งาน' : 'ระงับ'}</Badge>{u.mustChangePassword && <span className="ml-1"><Badge tone="amber">รอเปลี่ยนรหัส</Badge></span>}</td>
                <td className="td text-slate-500">{u.lastLoginAt ? new Date(u.lastLoginAt + 'Z').toLocaleString('th-TH') : '-'}</td>
                <td className="td whitespace-nowrap text-right">
                  <button className="btn-secondary mr-1" onClick={() => setModal({ type: 'edit', user: u })}>แก้ไข</button>
                  <button className="btn-secondary mr-1" onClick={() => setModal({ type: 'reset', user: u })}>รีเซ็ตรหัส</button>
                  {u.id !== me?.id && <button className="btn-secondary" onClick={() => setModal({ type: 'toggle', user: u })}>{u.isActive ? 'ระงับ' : 'เปิดใช้งาน'}</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.data && <Pagination info={list.data.pagination} onPage={setPage} />}
      </div>

      {modal?.type === 'create' && <UserForm roles={roles.data?.items ?? []} onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />}
      {modal?.type === 'edit' && <UserForm user={modal.user} isSelf={modal.user.id === me?.id} roles={roles.data?.items ?? []} onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />}
      {modal?.type === 'reset' && <ResetForm user={modal.user} onClose={() => setModal(null)} />}
      {modal?.type === 'toggle' && (
        <ConfirmDialog title={modal.user.isActive ? 'ระงับบัญชี' : 'เปิดใช้งานบัญชี'} busy={busy}
          message={modal.user.isActive ? `ต้องการระงับบัญชี "${modal.user.username}" ใช่หรือไม่? ผู้ใช้จะถูกออกจากระบบทันที` : `ต้องการเปิดใช้งานบัญชี "${modal.user.username}" ใช่หรือไม่?`}
          onConfirm={() => toggle(modal.user)} onCancel={() => setModal(null)} />
      )}
    </div>
  );
}

function UserForm({ user, isSelf, roles, onClose, onSaved }: { user?: User; isSelf?: boolean; roles: Role[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [username, setUsername] = useState(user?.username ?? '');
  const [password, setPassword] = useState('');
  const [roleId, setRoleId] = useState(user ? String(user.roleId) : '');
  const [employeeId, setEmployeeId] = useState(user?.employeeId ? String(user.employeeId) : '');
  const [mustChange, setMustChange] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const local: Record<string, string> = {};
    if (!user && username.trim().length < 3) local.username = 'ชื่อผู้ใช้ต้องมีอย่างน้อย 3 ตัวอักษร';
    if (!user && (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password))) local.password = 'รหัสผ่านอย่างน้อย 8 ตัว มีตัวอักษรและตัวเลข';
    if (!roleId) local.roleId = 'กรุณาเลือกบทบาท';
    setErrs(local); setFormErr('');
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      if (user) await api(`/users/${user.id}`, { method: 'PATCH', body: { roleId: Number(roleId), employeeId: employeeId ? Number(employeeId) : null } });
      else await api('/users', { method: 'POST', body: { username: username.trim(), password, roleId: Number(roleId), employeeId: employeeId ? Number(employeeId) : null, mustChangePassword: mustChange } });
      toast('success', user ? 'บันทึกการแก้ไขแล้ว' : 'สร้างผู้ใช้งานแล้ว');
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.details) setErrs(Object.fromEntries(e.details.map((d) => [d.field, d.message])));
      setFormErr(e instanceof ApiError ? e.message : 'บันทึกไม่สำเร็จ');
    } finally { setBusy(false); }
  }

  return (
    <Modal title={user ? `แก้ไขผู้ใช้ ${user.username}` : 'เพิ่มผู้ใช้งาน'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {formErr && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formErr}</div>}
        {!user && <Field label="ชื่อผู้ใช้ *" error={errs.username}><input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" /></Field>}
        {!user && <Field label="รหัสผ่านเริ่มต้น *" error={errs.password}><input type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></Field>}
        {!user && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} /> ให้ผู้ใช้เปลี่ยนรหัสผ่านเมื่อเข้าสู่ระบบครั้งถัดไป</label>
        )}
        <Field label="บทบาท *" error={errs.roleId}>
          <select className="input" value={roleId} onChange={(e) => setRoleId(e.target.value)} disabled={isSelf}>
            <option value="">- เลือก -</option>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          {isSelf && <span className="text-xs font-normal text-slate-500">ไม่สามารถเปลี่ยนบทบาทของตนเองได้</span>}
        </Field>
        <EmployeePicker label="ผูกกับพนักงาน (ไม่บังคับ)" value={employeeId} onChange={setEmployeeId} onlyWithoutAccount clearable
          initialLabel={user?.employeeId ? `${user.employeeCode} - ${user.employeeName}` : ''} />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'บันทึก'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ResetForm({ user, onClose }: { user: User; onClose: () => void }) {
  const toast = useToast();
  const [pw, setPw] = useState('');
  const [mustChange, setMustChange] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return setErr('รหัสผ่านอย่างน้อย 8 ตัว มีตัวอักษรและตัวเลข');
    setBusy(true); setErr('');
    try {
      await api(`/users/${user.id}/reset-password`, { method: 'POST', body: { newPassword: pw, mustChangePassword: mustChange } });
      toast('success', 'รีเซ็ตรหัสผ่านแล้ว'); onClose();
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }
  return (
    <Modal title={`รีเซ็ตรหัสผ่าน ${user.username}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {err && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        <Field label="รหัสผ่านชั่วคราว"><input type="password" className="input" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} /> ให้ผู้ใช้เปลี่ยนรหัสผ่านเมื่อเข้าสู่ระบบครั้งถัดไป</label>
        <p className="text-xs text-slate-500">ผู้ใช้จะถูกออกจากระบบทุกอุปกรณ์</p>
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button><button className="btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'รีเซ็ต'}</button></div>
      </form>
    </Modal>
  );
}


