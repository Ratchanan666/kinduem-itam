import { FormEvent, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDebounced, useFetch } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { REQUISITION_STATUS_LABEL, formatDateTime } from '../lib/format';
import { CancelRequestModal } from '../components/CancelRequestModal';
import { EmployeePicker } from '../components/EmployeePicker';
import { Badge, Field, Modal, PageInfo, Pagination, TableState } from '../components/ui';
import { ConsumableItem } from './ConsumablesPage';

interface ReqItemRow {
  id: number;
  consumableId: number;
  consumableCode: string;
  consumableName: string;
  unit: string;
  quantityOnHand: number;
  quantityRequested: number;
  quantityIssued: number | null;
}

interface ReqRow {
  id: number;
  requestNo: string;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  departmentName: string | null;
  reason: string;
  status: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  cancelReason: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  issuedBy: string | null;
  issuedAt: string | null;
  createdById: number | null;
  createdAt: string;
  items: ReqItemRow[];
}

const STATUS_TONE: Record<string, 'amber' | 'blue' | 'green' | 'red' | 'slate'> = {
  pending: 'amber',
  approved: 'blue',
  issued: 'green',
  rejected: 'red',
  cancelled: 'slate',
};

export default function RequisitionsPage() {
  const { user, can } = useAuth();
  const canRequest = can('requisition.request');
  const canApprove = can('requisition.approve');
  const canIssue = can('requisition.issue');
  const readAll = can('requisition.read_all');

  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);

  const [modal, setModal] = useState<
    | { type: 'create' }
    | { type: 'review'; row: ReqRow; decision: 'approved' | 'rejected' }
    | { type: 'issue' | 'cancel'; row: ReqRow }
    | null
  >(null);

  const list = useFetch(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (q) p.set('search', q);
    if (status) p.set('status', status);
    return api<{ items: ReqRow[]; pagination: PageInfo }>(`/requisitions?${p}`);
  }, [q, status, page]);

  const rows = list.data?.items ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">ระบบขอเบิกวัสดุสิ้นเปลือง (Requisition Requests)</h2>
          <p className="text-xs text-slate-500">ส่งคำขอเบิก อนุมัติ บันทึกจำนวนเบิกจ่ายจริง และตัดยอดคงเหลืออัตโนมัติ</p>
        </div>
        {canRequest && (
          <button className="btn-primary" onClick={() => setModal({ type: 'create' })}>+ ส่งคำขอเบิกวัสดุ</button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <input
          className="input max-w-xs"
          placeholder="ค้นหา เลขที่ใบเบิก / ผู้ขอ / เหตุผล"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <select className="input max-w-[14rem]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">ทุกสถานะ</option>
          {Object.entries(REQUISITION_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">เลขที่ใบเบิก</th>
              {readAll && <th className="th">ผู้ขอเบิก</th>}
              <th className="th">รายการวัสดุ / จำนวน</th>
              <th className="th">เหตุผลการเบิก</th>
              <th className="th">สถานะ</th>
              <th className="th text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <TableState loading={list.loading} error={list.error} empty={rows.length === 0} cols={6} />
            {!list.loading && rows.map((r) => {
              const isSelf = !!(user?.employee && user.employee.id === r.employeeId);
              const canCancelRow = (r.status === 'pending' || r.status === 'approved') && (isSelf || r.createdById === user?.id || canApprove);
              return (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="td font-mono font-medium">
                    <div>{r.requestNo}</div>
                    <div className="font-sans text-xs text-slate-400">{formatDateTime(r.createdAt)}</div>
                  </td>
                  {readAll && (
                    <td className="td">
                      <div>{r.employeeName} ({r.employeeCode})</div>
                      <div className="text-xs text-slate-500">{r.departmentName ?? '-'}</div>
                    </td>
                  )}
                  <td className="td text-xs">
                    {r.items.map((it) => (
                      <div key={it.id}>
                        <strong>{it.consumableName}</strong>: ขอ {it.quantityRequested} {it.unit}
                        {it.quantityIssued != null && (
                          <span className="ml-1 font-semibold text-green-700">(จ่ายจริง {it.quantityIssued} {it.unit})</span>
                        )}
                      </div>
                    ))}
                  </td>
                  <td className="td text-xs text-slate-700">
                    <div>{r.reason}</div>
                    {r.reviewNote && <div className="text-slate-500">หมายเหตุอนุมัติ: {r.reviewNote}</div>}
                    {r.status === 'cancelled' && r.cancelledAt && (
                      <div className="text-red-700">ยกเลิกโดย {r.cancelledBy ?? '-'} ({formatDateTime(r.cancelledAt)}){r.cancelReason ? ` เหตุผล: ${r.cancelReason}` : ''}</div>
                    )}
                  </td>
                  <td className="td">
                    <Badge tone={STATUS_TONE[r.status] ?? 'slate'}>{REQUISITION_STATUS_LABEL[r.status] ?? r.status}</Badge>
                    {r.issuedAt && <div className="mt-0.5 text-xs text-slate-400">จ่ายโดย {r.issuedBy}</div>}
                  </td>
                  <td className="td whitespace-nowrap text-right">
                    {canApprove && r.status === 'pending' && !isSelf && (
                      <>
                        <button className="btn-primary mr-1 py-1.5 text-xs" onClick={() => setModal({ type: 'review', row: r, decision: 'approved' })}>อนุมัติ</button>
                        <button className="btn-secondary mr-1 text-xs text-red-700" onClick={() => setModal({ type: 'review', row: r, decision: 'rejected' })}>ปฏิเสธ</button>
                      </>
                    )}
                    {canIssue && r.status === 'approved' && (
                      <button className="btn-primary mr-1 py-1.5 text-xs" onClick={() => setModal({ type: 'issue', row: r })}>จ่ายวัสดุ / ตัดสต็อก</button>
                    )}
                    {canCancelRow && (
                      <button className="btn-secondary text-xs" onClick={() => setModal({ type: 'cancel', row: r })}>ยกเลิก</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {list.data && <Pagination info={list.data.pagination} onPage={setPage} />}
      </div>

      {modal?.type === 'create' && (
        <CreateReqModal readAll={readAll} hasOwnEmployee={!!user?.employee}
          onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />
      )}
      {modal?.type === 'review' && (
        <ReviewReqModal row={modal.row} decision={modal.decision}
          onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />
      )}
      {modal?.type === 'issue' && (
        <IssueReqModal row={modal.row} onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />
      )}
      {modal?.type === 'cancel' && (
        <CancelRequestModal title="ยกเลิกใบขอเบิกวัสดุ" url={`/requisitions/${modal.row.id}/cancel`} requestNo={modal.row.requestNo}
          approved={modal.row.status === 'approved'} onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />
      )}
    </div>
  );
}

function CreateReqModal({ readAll, hasOwnEmployee, onClose, onSaved }: {
  readAll: boolean; hasOwnEmployee: boolean; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [employeeId, setEmployeeId] = useState('');
  const [lines, setLines] = useState<{ consumableId: string; quantityRequested: string }[]>([
    { consumableId: '', quantityRequested: '1' },
  ]);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const consumables = useFetch(() => api<{ items: ConsumableItem[] }>('/consumables?pageSize=100'), []);

  const availItems = (consumables.data?.items ?? []).filter((c) => c.isActive && c.quantityOnHand > 0);

  function updateLine(idx: number, patch: Partial<{ consumableId: string; quantityRequested: string }>) {
    setLines((s) => s.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!hasOwnEmployee && readAll && !employeeId) return setErr('กรุณาเลือกพนักงานผู้ขอเบิก');
    const parsed = lines
      .filter((l) => l.consumableId)
      .map((l) => ({ consumableId: Number(l.consumableId), quantityRequested: Number(l.quantityRequested) }));
    if (!parsed.length) return setErr('กรุณาเลือกวัสดุอย่างน้อย 1 รายการ');
    if (new Set(parsed.map((p) => p.consumableId)).size !== parsed.length) return setErr('ห้ามเลือกวัสดุซ้ำกัน');
    if (parsed.some((p) => !Number.isInteger(p.quantityRequested) || p.quantityRequested < 1)) return setErr('จำนวนเบิกต้องเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป');
    if (!reason.trim()) return setErr('กรุณาระบุเหตุผลในการเบิก');

    setBusy(true); setErr('');
    try {
      await api('/requisitions', {
        method: 'POST',
        body: { ...(employeeId ? { employeeId: Number(employeeId) } : {}), items: parsed, reason: reason.trim() },
      });
      toast('success', 'ส่งคำขอเบิกวัสดุสำเร็จ');
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title="ส่งคำขอเบิกวัสดุสิ้นเปลือง" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3 text-sm">
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        {readAll && !hasOwnEmployee && (
          <EmployeePicker label="พนักงานผู้ขอเบิก *" value={employeeId} onChange={setEmployeeId} />
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-medium">รายการวัสดุที่ต้องการเบิก *</span>
            <button type="button" className="btn-secondary text-xs" onClick={() => setLines((s) => [...s, { consumableId: '', quantityRequested: '1' }])}>
              + เพิ่มแถววัสดุ
            </button>
          </div>
          {lines.map((line, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <select className="input flex-1" value={line.consumableId} onChange={(e) => updateLine(idx, { consumableId: e.target.value })}>
                <option value="">- เลือกวัสดุ -</option>
                {availItems.map((c) => (
                  <option key={c.id} value={c.id}>{c.code} - {c.name} (คงเหลือ {c.quantityOnHand} {c.unit})</option>
                ))}
              </select>
              <input
                type="number"
                min="1"
                className="input w-28"
                placeholder="จำนวน"
                value={line.quantityRequested}
                onChange={(e) => updateLine(idx, { quantityRequested: e.target.value })}
              />
              {lines.length > 1 && (
                <button type="button" className="btn-secondary text-xs text-red-600" onClick={() => setLines((s) => s.filter((_, i) => i !== idx))}>
                  ลบ
                </button>
              )}
            </div>
          ))}
        </div>

        <Field label="เหตุผลในการเบิก *">
          <textarea rows={2} className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="เช่น เดินสายแลนจุดติดตั้งโต๊ะทำงานใหม่แผนกบัญชี" />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังส่งคำขอ...' : 'ส่งคำขอเบิก'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ReviewReqModal({ row, decision, onClose, onSaved }: {
  row: ReqRow; decision: 'approved' | 'rejected'; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      await api(`/requisitions/${row.id}/review`, { method: 'POST', body: { decision, note: note.trim() || null } });
      toast('success', decision === 'approved' ? 'อนุมัติใบขอเบิกแล้ว' : 'ปฏิเสธใบขอเบิกแล้ว');
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title={`${decision === 'approved' ? 'อนุมัติ' : 'ปฏิเสธ'}ใบขอเบิก ${row.requestNo}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        <p className="text-slate-600">ผู้ขอเบิก: <strong>{row.employeeName}</strong></p>
        <Field label="หมายเหตุ">
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className={decision === 'approved' ? 'btn-primary' : 'rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700'} disabled={busy}>
            {busy ? 'กำลังบันทึก...' : decision === 'approved' ? 'ยืนยันอนุมัติ' : 'ยืนยันปฏิเสธ'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function IssueReqModal({ row, onClose, onSaved }: { row: ReqRow; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [qtys, setQtys] = useState<Record<number, string>>(
    Object.fromEntries(row.items.map((i) => [i.id, String(i.quantityRequested)]))
  );
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const items = row.items.map((i) => ({ requisitionItemId: i.id, quantityIssued: Number(qtys[i.id] ?? 0) }));
    if (items.some((x, idx) => !Number.isInteger(x.quantityIssued) || x.quantityIssued < 0 || x.quantityIssued > row.items[idx].quantityRequested)) {
      return setErr('จำนวนจ่ายจริงต้องไม่ติดลบและไม่เกินจำนวนที่ขอเบิก');
    }
    setBusy(true); setErr('');
    try {
      await api(`/requisitions/${row.id}/issue`, { method: 'POST', body: { items, note: note.trim() || null } });
      toast('success', 'บันทึกการจ่ายวัสดุและปรับยอดคงเหลือเรียบร้อยแล้ว');
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title={`บันทึกการจ่ายวัสดุจริง (${row.requestNo})`} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3 text-sm">
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr><th className="th">วัสดุ</th><th className="th text-right">คงเหลือ</th><th className="th text-right">ขอเบิก</th><th className="th text-right">จำนวนจ่ายจริง</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {row.items.map((it) => (
              <tr key={it.id}>
                <td className="td">{it.consumableName} ({it.unit})</td>
                <td className="td text-right font-mono">{it.quantityOnHand}</td>
                <td className="td text-right font-mono">{it.quantityRequested}</td>
                <td className="td text-right">
                  <input
                    type="number"
                    min="0"
                    max={it.quantityRequested}
                    className="input ml-auto w-24 text-right font-mono"
                    value={qtys[it.id] ?? ''}
                    onChange={(e) => setQtys((s) => ({ ...s, [it.id]: e.target.value }))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Field label="หมายเหตุการจ่ายวัสดุ">
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น รับวัสดุที่ห้อง IT เรียบร้อย" />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังตัดสต็อก...' : 'ยืนยันจ่ายวัสดุ'}</button>
        </div>
      </form>
    </Modal>
  );
}

