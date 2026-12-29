import { FormEvent, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDebounced, useFetch } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { BORROW_STATUS_LABEL, formatDate, formatDateTime, todayLocal } from '../lib/format';
import { CancelRequestModal } from '../components/CancelRequestModal';
import { EmployeePicker } from '../components/EmployeePicker';
import { HandoverButton } from '../components/HandoverButton';
import { Badge, ConfirmDialog, Field, Modal, PageInfo, Pagination, TableState } from '../components/ui';

interface BorrowItemRow {
  id: number;
  assetId: number;
  assetCode: string;
  assetName: string;
  categoryName: string;
  currentAssetStatus: string;
  handedOverAt: string | null;
  handedOverBy: string | null;
  returnedAt: string | null;
  receivedBy: string | null;
  returnCondition: string | null;
}

interface BorrowRow {
  id: number;
  requestNo: string;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  departmentName: string | null;
  reason: string;
  neededDate: string;
  expectedReturnDate: string | null;
  status: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  cancelReason: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  createdById: number | null;
  createdAt: string;
  items: BorrowItemRow[];
}

const STATUS_TONE: Record<string, 'amber' | 'blue' | 'green' | 'red' | 'slate'> = {
  pending: 'amber',
  approved: 'blue',
  handed_over: 'amber',
  returned: 'green',
  rejected: 'red',
  cancelled: 'slate',
};

export default function BorrowsPage() {
  const { user, can } = useAuth();
  const toast = useToast();
  const canRequest = can('borrow.request');
  const canApprove = can('borrow.approve');
  const canHandover = can('borrow.handover');
  const readAll = can('borrow.read_all');

  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);

  const [modal, setModal] = useState<
    | { type: 'create' }
    | { type: 'detail' | 'review' | 'handover' | 'return' | 'cancel'; row: BorrowRow; decision?: 'approved' | 'rejected' }
    | null
  >(null);
  const [busy, setBusy] = useState(false);

  const list = useFetch(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (q) p.set('search', q);
    if (status) p.set('status', status);
    return api<{ items: BorrowRow[]; pagination: PageInfo }>(`/borrows?${p}`);
  }, [q, status, page]);

  const rows = list.data?.items ?? [];

  async function doHandover(row: BorrowRow) {
    setBusy(true);
    try {
      await api(`/borrows/${row.id}/handover`, { method: 'POST' });
      toast('success', `บันทึกการส่งมอบอุปกรณ์ใบคำขอ ${row.requestNo} แล้ว`);
      setModal(null);
      list.reload();
    } catch (e) {
      toast('error', e instanceof ApiError ? e.message : 'ส่งมอบไม่สำเร็จ');
      setModal(null);
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">ระบบยืม–คืนอุปกรณ์ IT (Borrowing Requests)</h2>
          <p className="text-xs text-slate-500">ส่งคำขอยืม อนุมัติ ส่งมอบอุปกรณ์ และบันทึกการรับคืน</p>
        </div>
        {canRequest && (
          <button className="btn-primary" onClick={() => setModal({ type: 'create' })}>+ ส่งคำขอยืมอุปกรณ์</button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <input
          className="input max-w-xs"
          placeholder="ค้นหา เลขที่ใบยืม / ผู้ขอ / เหตุผล"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <select className="input max-w-[14rem]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">ทุกสถานะ</option>
          {Object.entries(BORROW_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">เลขที่คำขอ</th>
              {readAll && <th className="th">ผู้ขอยืม</th>}
              <th className="th">อุปกรณ์ที่ขอยืม</th>
              <th className="th">วันที่ใช้ – กำหนดคืน</th>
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
                    <button className="text-brand-700 hover:underline" onClick={() => setModal({ type: 'detail', row: r })}>
                      {r.requestNo}
                    </button>
                    <div className="text-xs font-sans text-slate-400">{formatDateTime(r.createdAt)}</div>
                  </td>
                  {readAll && (
                    <td className="td">
                      <div>{r.employeeName} ({r.employeeCode})</div>
                      <div className="text-xs text-slate-500">{r.departmentName ?? '-'}</div>
                    </td>
                  )}
                  <td className="td">
                    <div className="space-y-0.5 text-xs">
                      {r.items.map((it) => (
                        <div key={it.id}>
                          <span className="font-mono font-semibold">{it.assetCode}</span> – {it.assetName}
                          {it.returnedAt && <span className="ml-1 text-green-700">(คืนแล้ว)</span>}
                        </div>
                      ))}
                    </div>
                    <div className="mt-1 truncate text-xs text-slate-500">เหตุผล: {r.reason}</div>
                    {r.cancelReason && <div className="text-xs text-red-700">เหตุผลที่ยกเลิก: {r.cancelReason}</div>}
                  </td>
                  <td className="td text-xs">
                    <div>ใช้: {formatDate(r.neededDate)}</div>
                    <div className="text-slate-500">คืน: {formatDate(r.expectedReturnDate)}</div>
                  </td>
                  <td className="td">
                    <Badge tone={STATUS_TONE[r.status] ?? 'slate'}>{BORROW_STATUS_LABEL[r.status] ?? r.status}</Badge>
                  </td>
                  <td className="td whitespace-nowrap text-right">
                    <button className="btn-secondary mr-1 text-xs" onClick={() => setModal({ type: 'detail', row: r })}>รายละเอียด</button>
                    {canApprove && r.status === 'pending' && !isSelf && (
                      <>
                        <button className="btn-primary mr-1 py-1.5 text-xs" onClick={() => setModal({ type: 'review', row: r, decision: 'approved' })}>อนุมัติ</button>
                        <button className="btn-secondary mr-1 text-xs text-red-700" onClick={() => setModal({ type: 'review', row: r, decision: 'rejected' })}>ปฏิเสธ</button>
                      </>
                    )}
                    {canHandover && r.status === 'approved' && (
                      <button className="btn-primary mr-1 py-1.5 text-xs" onClick={() => setModal({ type: 'handover', row: r })}>ส่งมอบอุปกรณ์</button>
                    )}
                    {canHandover && (r.status === 'handed_over' || r.status === 'returned') && (
                      <HandoverButton target={{ borrowRequestId: r.id }} className="mr-1" />
                    )}
                    {canHandover && r.status === 'handed_over' && (
                      <button className="btn-primary mr-1 py-1.5 text-xs" onClick={() => setModal({ type: 'return', row: r })}>รับคืนอุปกรณ์</button>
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
        <CreateBorrowModal readAll={readAll} hasOwnEmployee={!!user?.employee}
          onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />
      )}
      {modal?.type === 'detail' && <BorrowDetailModal row={modal.row} onClose={() => setModal(null)} />}
      {modal?.type === 'review' && (
        <ReviewBorrowModal row={modal.row} decision={modal.decision!}
          onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />
      )}
      {modal?.type === 'handover' && (
        <ConfirmDialog
          title="ยืนยันการส่งมอบอุปกรณ์"
          message={`ยืนยันการส่งมอบอุปกรณ์ตามคำขอ ${modal.row.requestNo} ให้แก่ ${modal.row.employeeName} ใช่หรือไม่? ระบบจะเปลี่ยนสถานะทรัพย์สินเป็น "ถูกยืม"`}
          confirmText="ยืนยันส่งมอบ"
          busy={busy}
          onConfirm={() => doHandover(modal.row)}
          onCancel={() => setModal(null)}
        />
      )}
      {modal?.type === 'cancel' && (
        <CancelRequestModal title="ยกเลิกคำขอยืม" url={`/borrows/${modal.row.id}/cancel`} requestNo={modal.row.requestNo}
          approved={modal.row.status === 'approved'} onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />
      )}
      {modal?.type === 'return' && (
        <ReturnBorrowModal row={modal.row} onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />
      )}
    </div>
  );
}

function CreateBorrowModal({ readAll, hasOwnEmployee, onClose, onSaved }: {
  readAll: boolean; hasOwnEmployee: boolean; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const today = todayLocal();
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [employeeId, setEmployeeId] = useState('');
  const [assetIds, setAssetIds] = useState<number[]>([]);
  const [neededDate, setNeededDate] = useState(today);
  const [expectedReturnDate, setExpectedReturnDate] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const avail = useFetch(
    () => api<{ items: { id: number; assetCode: string; name: string; categoryName: string; brand: string | null; model: string | null; locationName: string | null }[] }>(
      `/assets/borrowable?pageSize=100${q ? `&search=${encodeURIComponent(q)}` : ''}`
    ),
    [q]
  );

  function toggleAsset(id: number) {
    setAssetIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!hasOwnEmployee && readAll && !employeeId) return setErr('กรุณาเลือกพนักงานผู้ขอยืม');
    if (assetIds.length === 0) return setErr('กรุณาเลือกอุปกรณ์อย่างน้อย 1 รายการ');
    if (!reason.trim()) return setErr('กรุณาระบุเหตุผลการยืม');
    if (expectedReturnDate && expectedReturnDate < neededDate) return setErr('กำหนดวันคืนต้องไม่ก่อนวันที่ใช้งาน');

    setBusy(true); setErr('');
    try {
      await api('/borrows', {
        method: 'POST',
        body: {
          ...(employeeId ? { employeeId: Number(employeeId) } : {}),
          assetIds,
          neededDate,
          expectedReturnDate: expectedReturnDate || null,
          reason: reason.trim(),
        },
      });
      toast('success', 'ส่งคำขอยืมอุปกรณ์สำเร็จ');
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'ส่งคำขอไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title="ส่งคำขอยืมอุปกรณ์ IT" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3 text-sm">
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        {readAll && !hasOwnEmployee && (
          <EmployeePicker label="พนักงานผู้ขอยืม *" value={employeeId} onChange={setEmployeeId} />
        )}

        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="font-medium">เลือกอุปกรณ์ที่พร้อมให้ยืม * (เลือกแล้ว {assetIds.length} รายการ)</span>
            <input className="input max-w-[14rem] py-1 text-xs" placeholder="ค้นหาอุปกรณ์..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200">
            <table className="w-full">
              <thead className="bg-slate-50">
                <tr><th className="th w-9" /><th className="th">รหัส</th><th className="th">ชื่ออุปกรณ์</th><th className="th">ประเภท</th><th className="th">สถานที่</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {avail.loading && <tr><td colSpan={5} className="py-4 text-center text-xs text-slate-500">กำลังโหลด...</td></tr>}
                {!avail.loading && (avail.data?.items.length ?? 0) === 0 && (
                  <tr><td colSpan={5} className="py-4 text-center text-xs text-slate-500">ไม่มีอุปกรณ์ที่พร้อมให้ยืมในขณะนี้</td></tr>
                )}
                {avail.data?.items.map((a) => (
                  <tr key={a.id} className="cursor-pointer hover:bg-slate-50" onClick={() => toggleAsset(a.id)}>
                    <td className="td"><input type="checkbox" checked={assetIds.includes(a.id)} onChange={() => {}} /></td>
                    <td className="td font-mono text-xs">{a.assetCode}</td>
                    <td className="td text-xs font-medium">{a.name} {[a.brand, a.model].filter(Boolean).join(' ')}</td>
                    <td className="td text-xs">{a.categoryName}</td>
                    <td className="td text-xs text-slate-500">{a.locationName ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="วันที่ต้องการใช้งาน *">
            <input type="date" className="input" value={neededDate} onChange={(e) => setNeededDate(e.target.value)} />
          </Field>
          <Field label="กำหนดวันคืน (ไม่บังคับ)">
            <input type="date" className="input" value={expectedReturnDate} onChange={(e) => setExpectedReturnDate(e.target.value)} />
          </Field>
        </div>

        <Field label="เหตุผลและความจำเป็นในการยืม *">
          <textarea rows={2} className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="เช่น ใช้ประชุมนำเสนองานลูกค้าที่ห้องประชุมชั้น 2" />
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังส่งคำขอ...' : 'ส่งคำขอยืม'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ReviewBorrowModal({ row, decision, onClose, onSaved }: {
  row: BorrowRow; decision: 'approved' | 'rejected'; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      await api(`/borrows/${row.id}/review`, { method: 'POST', body: { decision, note: note.trim() || null } });
      toast('success', decision === 'approved' ? 'อนุมัติคำขอยืมแล้ว' : 'ปฏิเสธคำขอยืมแล้ว');
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title={`${decision === 'approved' ? 'อนุมัติ' : 'ปฏิเสธ'}คำขอยืม ${row.requestNo}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        <p className="text-slate-600">ผู้ขอ: <strong>{row.employeeName}</strong> • อุปกรณ์ {row.items.length} รายการ</p>
        <Field label="หมายเหตุผู้อนุมัติ">
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={decision === 'rejected' ? 'ระบุเหตุผลที่ไม่อนุมัติ' : 'หมายเหตุเพิ่มเติม (ถ้ามี)'} />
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

function ReturnBorrowModal({ row, onClose, onSaved }: { row: BorrowRow; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const unreturned = row.items.filter((i) => !i.returnedAt);
  const [checked, setChecked] = useState<Record<number, boolean>>(
    Object.fromEntries(unreturned.map((i) => [i.id, true]))
  );
  const [cond, setCond] = useState<Record<number, string>>(
    Object.fromEntries(unreturned.map((i) => [i.id, 'สภาพปกติ']))
  );
  const [damaged, setDamaged] = useState<Record<number, boolean>>({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const items = unreturned
      .filter((i) => checked[i.id])
      .map((i) => ({ borrowItemId: i.id, returnCondition: cond[i.id] || null, damaged: !!damaged[i.id] }));
    if (!items.length) return setErr('กรุณาเลือกรายการที่รับคืนอย่างน้อย 1 รายการ');
    setBusy(true); setErr('');
    try {
      await api(`/borrows/${row.id}/return`, { method: 'POST', body: { items } });
      toast('success', 'บันทึกการรับคืนอุปกรณ์เรียบร้อยแล้ว');
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title={`บันทึกการรับคืนอุปกรณ์ (${row.requestNo})`} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3 text-sm">
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        <div className="space-y-2">
          {unreturned.map((it) => (
            <div key={it.id} className="rounded-lg border border-slate-200 p-3">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 font-medium">
                  <input type="checkbox" checked={!!checked[it.id]} onChange={(e) => setChecked((s) => ({ ...s, [it.id]: e.target.checked }))} />
                  <span className="font-mono">{it.assetCode}</span> – {it.assetName}
                </label>
                <label className="flex items-center gap-1.5 text-xs text-red-700">
                  <input type="checkbox" checked={!!damaged[it.id]} onChange={(e) => setDamaged((s) => ({ ...s, [it.id]: e.target.checked }))} />
                  อุปกรณ์ชำรุด (ส่งซ่อมต่อ)
                </label>
              </div>
              <input
                className="input mt-2 py-1.5 text-xs"
                placeholder="สภาพอุปกรณ์เมื่อรับคืน..."
                value={cond[it.id] ?? ''}
                onChange={(e) => setCond((s) => ({ ...s, [it.id]: e.target.value }))}
              />
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'ยืนยันรับคืน'}</button>
        </div>
      </form>
    </Modal>
  );
}

function BorrowDetailModal({ row, onClose }: { row: BorrowRow; onClose: () => void }) {
  return (
    <Modal title={`รายละเอียดใบขอยืม ${row.requestNo}`} onClose={onClose} wide>
      <div className="space-y-4 text-sm">
        <dl className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-xs sm:grid-cols-3">
          <div><dt className="text-slate-500">ผู้ขอยืม</dt><dd className="font-medium">{row.employeeName} ({row.employeeCode})</dd></div>
          <div><dt className="text-slate-500">วันที่ต้องการใช้</dt><dd className="font-medium">{formatDate(row.neededDate)}</dd></div>
          <div><dt className="text-slate-500">กำหนดคืน</dt><dd className="font-medium">{formatDate(row.expectedReturnDate)}</dd></div>
          <div><dt className="text-slate-500">สถานะ</dt><dd><Badge tone={STATUS_TONE[row.status] ?? 'slate'}>{BORROW_STATUS_LABEL[row.status]}</Badge></dd></div>
          <div><dt className="text-slate-500">ผู้อนุมัติ</dt><dd>{row.reviewedBy ?? '-'} ({formatDateTime(row.reviewedAt)})</dd></div>
          <div><dt className="text-slate-500">หมายเหตุอนุมัติ</dt><dd>{row.reviewNote ?? '-'}</dd></div>
          {row.status === 'cancelled' && (
            <div className="col-span-2 sm:col-span-3"><dt className="text-slate-500">การยกเลิก</dt>
              <dd className="text-red-700">{row.cancelledBy ?? '-'} ({formatDateTime(row.cancelledAt)}) เหตุผล: {row.cancelReason ?? '-'}</dd></div>
          )}
          <div className="col-span-2 sm:col-span-3"><dt className="text-slate-500">เหตุผลการยืม</dt><dd>{row.reason}</dd></div>
        </dl>

        <table className="w-full">
          <thead className="bg-slate-50">
            <tr><th className="th">รหัส</th><th className="th">อุปกรณ์</th><th className="th">วันส่งมอบ</th><th className="th">วันรับคืน</th><th className="th">สภาพเมื่อคืน</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {row.items.map((it) => (
              <tr key={it.id}>
                <td className="td font-mono text-xs">{it.assetCode}</td>
                <td className="td text-xs">{it.assetName}</td>
                <td className="td text-xs">{formatDateTime(it.handedOverAt)} {it.handedOverBy ? `(${it.handedOverBy})` : ''}</td>
                <td className="td text-xs">{formatDateTime(it.returnedAt)} {it.receivedBy ? `(${it.receivedBy})` : ''}</td>
                <td className="td text-xs">{it.returnCondition ?? '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

