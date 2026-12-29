import { FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useDebounced, useFetch } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { formatDateTime } from '../lib/format';
import { Badge, Field, Modal, PageInfo, Pagination, TableState } from '../components/ui';

export default function SettingsPage() {
  const [tab, setTab] = useState<'general' | 'departments' | 'categories' | 'locations' | 'vendors' | 'audit'>('general');

  const tabs = [
    { key: 'general', label: 'ตั้งค่าทั่วไป / แจ้งเตือน' },
    { key: 'departments', label: 'แผนก (Departments)' },
    { key: 'categories', label: 'ประเภททรัพย์สิน' },
    { key: 'locations', label: 'สถานที่ตั้ง' },
    { key: 'vendors', label: 'ร้านซ่อมภายนอก' },
    { key: 'audit', label: 'Audit Logs' },
  ] as const;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">ตั้งค่าระบบและข้อมูลพื้นฐาน (System Settings)</h2>
        <p className="text-xs text-slate-500">จัดการเกณฑ์แจ้งเตือนวงจรอายุทรัพย์สิน ข้อมูลหลักขององค์กร และประวัติความปลอดภัย</p>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`border-b-2 px-4 py-2 text-sm font-medium ${
              tab === t.key ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'general' && <GeneralSettingsPanel />}
      {tab === 'departments' && <MasterListPanel kind="departments" />}
      {tab === 'categories' && <MasterListPanel kind="categories" />}
      {tab === 'locations' && <MasterListPanel kind="locations" />}
      {tab === 'vendors' && <MasterListPanel kind="vendors" />}
      {tab === 'audit' && <AuditLogsPanel />}
    </div>
  );
}

function GeneralSettingsPanel() {
  const toast = useToast();
  const s = useFetch(() => api<{ companyName: string; warrantyDays: number; eolDays: number }>('/settings'), []);
  const [companyName, setCompanyName] = useState('');
  const [warrantyDays, setWarrantyDays] = useState('30');
  const [eolDays, setEolDays] = useState('90');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (s.data) {
      setCompanyName(s.data.companyName);
      setWarrantyDays(String(s.data.warrantyDays));
      setEolDays(String(s.data.eolDays));
    }
  }, [s.data]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/settings', {
        method: 'PUT',
        body: { companyName: companyName.trim(), warrantyDays: Number(warrantyDays), eolDays: Number(eolDays) },
      });
      toast('success', 'บันทึกการตั้งค่าระบบแล้ว');
      s.reload();
    } catch (ex) {
      toast('error', ex instanceof ApiError ? ex.message : 'บันทึกไม่สำเร็จ');
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={save} className="max-w-xl space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <Field label="ชื่อบริษัท (แสดงบนหัวรายงานและสติกเกอร์ Barcode)">
        <input className="input" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="แจ้งเตือนใกล้หมดประกันล่วงหน้า (วัน)">
          <input type="number" min="1" max="365" className="input" value={warrantyDays} onChange={(e) => setWarrantyDays(e.target.value)} />
        </Field>
        <Field label="แจ้งเตือนใกล้ครบอายุการใช้งานล่วงหน้า (วัน)">
          <input type="number" min="1" max="730" className="input" value={eolDays} onChange={(e) => setEolDays(e.target.value)} />
        </Field>
      </div>
      <p className="text-xs text-slate-500">
        หมายเหตุ: เมื่อถึงเกณฑ์แจ้งเตือนอายุการใช้งาน ระบบจะแจ้งเตือนให้ IT Support ประเมินสภาพโดยไม่ปลดระวางอัตโนมัติ
      </p>
      <button className="btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่า'}</button>
    </form>
  );
}

function MasterListPanel({ kind }: { kind: 'departments' | 'categories' | 'locations' | 'vendors' }) {
  const toast = useToast();
  const endpoint =
    kind === 'departments'
      ? '/settings/departments'
      : kind === 'categories'
        ? '/assets/categories?all=true'
        : kind === 'locations'
          ? '/assets/locations?all=true'
          : '/repairs/vendors?all=true';

  const list = useFetch(() => api<{ items: any[] }>(endpoint), [endpoint]);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      if (kind === 'departments') await api('/departments', { method: 'POST', body: { name: name.trim() } });
      else if (kind === 'categories') await api('/assets/categories', { method: 'POST', body: { code: code.trim().toUpperCase(), name: name.trim() } });
      else if (kind === 'locations') await api('/assets/locations', { method: 'POST', body: { name: name.trim() } });
      else await api('/repairs/vendors', { method: 'POST', body: { name: name.trim(), contact: contact.trim() || null } });

      setCode(''); setName(''); setContact('');
      toast('success', 'เพิ่มรายการสำเร็จ');
      list.reload();
    } catch (ex) {
      toast('error', ex instanceof ApiError ? ex.message : 'ไม่สำเร็จ');
    } finally { setBusy(false); }
  }

  async function toggle(item: any) {
    const patchUrl =
      kind === 'departments'
        ? `/settings/departments/${item.id}`
        : kind === 'categories'
          ? `/assets/categories/${item.id}`
          : kind === 'locations'
            ? `/assets/locations/${item.id}`
            : `/repairs/vendors/${item.id}`;
    try {
      await api(patchUrl, { method: 'PATCH', body: { isActive: !item.isActive } });
      list.reload();
    } catch (ex) {
      toast('error', ex instanceof ApiError ? ex.message : 'เปลี่ยนสถานะไม่สำเร็จ');
    }
  }

  return (
    <div className="max-w-3xl space-y-4">
      <form onSubmit={add} className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        {kind === 'categories' && (
          <label className="text-xs font-medium">
            รหัสย่อ (เช่น NB) *
            <input className="input mt-1 w-28 font-mono uppercase" value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
        )}
        <label className="flex-1 text-xs font-medium">
          ชื่อรายการ *
          <input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        {kind === 'vendors' && (
          <label className="flex-1 text-xs font-medium">
            ข้อมูลติดต่อ / เบอร์โทร
            <input className="input mt-1" value={contact} onChange={(e) => setContact(e.target.value)} />
          </label>
        )}
        <button className="btn-primary" disabled={busy}>+ เพิ่มรายการ</button>
      </form>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              {kind === 'categories' && <th className="th">รหัส</th>}
              <th className="th">ชื่อรายการ</th>
              {kind === 'vendors' && <th className="th">ติดต่อ</th>}
              <th className="th">สถานะ</th>
              <th className="th text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <TableState loading={list.loading} error={list.error} empty={(list.data?.items.length ?? 0) === 0} cols={5} />
            {list.data?.items.map((it) => (
              <tr key={it.id}>
                {kind === 'categories' && <td className="td font-mono font-semibold">{it.code}</td>}
                <td className="td">{it.name}</td>
                {kind === 'vendors' && <td className="td text-xs text-slate-500">{it.contact ?? '-'}</td>}
                <td className="td"><Badge tone={it.isActive ? 'green' : 'slate'}>{it.isActive ? 'ใช้งาน' : 'ปิดใช้งาน'}</Badge></td>
                <td className="td text-right">
                  <button className="btn-secondary text-xs" onClick={() => toggle(it)}>
                    {it.isActive ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AuditLogsPanel() {
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [entity, setEntity] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<any | null>(null);

  const logs = useFetch(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (q) p.set('search', q);
    if (entity) p.set('entity', entity);
    return api<{ items: any[]; pagination: PageInfo }>(`/settings/audit-logs?${p}`);
  }, [q, entity, page]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input className="input max-w-xs" placeholder="ค้นหา ชื่อผู้ใช้ / การกระทำ / ID" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <select className="input max-w-[13rem]" value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }}>
          <option value="">ทุกโมดูล (All Entities)</option>
          <option value="user">user</option>
          <option value="employee">employee</option>
          <option value="asset">asset</option>
          <option value="consumable">consumable</option>
          <option value="borrow_request">borrow_request</option>
          <option value="requisition_request">requisition_request</option>
          <option value="repair_request">repair_request</option>
          <option value="settings">settings</option>
        </select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr><th className="th">วัน-เวลา</th><th className="th">ผู้ใช้</th><th className="th">การกระทำ</th><th className="th">ข้อมูล</th><th className="th">IP</th><th className="th text-right">รายละเอียด</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <TableState loading={logs.loading} error={logs.error} empty={(logs.data?.items.length ?? 0) === 0} cols={6} />
            {logs.data?.items.map((l) => (
              <tr key={l.id} className="hover:bg-slate-50">
                <td className="td text-xs">{formatDateTime(l.createdAt)}</td>
                <td className="td text-xs font-medium">{l.username ?? '-'}</td>
                <td className="td"><Badge tone="blue">{l.action}</Badge></td>
                <td className="td font-mono text-xs">{l.entity}{l.entityId ? ` #${l.entityId}` : ''}</td>
                <td className="td font-mono text-xs text-slate-400">{l.ip ?? '-'}</td>
                <td className="td text-right">
                  {(l.oldValues || l.newValues) && (
                    <button className="btn-secondary text-xs" onClick={() => setSelected(l)}>ดูข้อมูล</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {logs.data && <Pagination info={logs.data.pagination} onPage={setPage} />}
      </div>

      {selected && (
        <Modal title={`Audit Log #${selected.id} (${selected.action} ${selected.entity})`} onClose={() => setSelected(null)} wide>
          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            <div>
              <div className="mb-1 font-semibold text-slate-600">ค่าเดิม (Old Values)</div>
              <pre className="max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 text-slate-100">
                {selected.oldValues ? JSON.stringify(typeof selected.oldValues === 'string' ? JSON.parse(selected.oldValues) : selected.oldValues, null, 2) : '-'}
              </pre>
            </div>
            <div>
              <div className="mb-1 font-semibold text-slate-600">ค่าใหม่ (New Values)</div>
              <pre className="max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 text-slate-100">
                {selected.newValues ? JSON.stringify(typeof selected.newValues === 'string' ? JSON.parse(selected.newValues) : selected.newValues, null, 2) : '-'}
              </pre>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

