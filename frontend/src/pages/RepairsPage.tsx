import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDebounced, useFetch } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { shrinkPhoto } from '../lib/image';
import { REPAIR_STATUS_LABEL, REPAIR_TYPE_LABEL, REPAIR_URGENCY_LABEL, REPAIR_URGENCY_TONE, formatDateTime, formatMoney } from '../lib/format';
import { EmployeePicker } from '../components/EmployeePicker';
import { Badge, Field, Modal, PageInfo, Pagination, TableState } from '../components/ui';

const MAX_PHOTOS = 3;
type Urgency = 'low' | 'normal' | 'high' | 'critical';

export interface RepairItem {
  id: number;
  repairNo: string;
  assetId: number;
  assetCode: string;
  assetName: string;
  assetBrand: string | null;
  assetModel: string | null;
  serialNumber: string | null;
  categoryName: string;
  reportedByEmployeeId: number;
  reportedByCode: string;
  reportedByName: string;
  departmentName: string | null;
  reportedAt: string;
  symptom: string;
  urgency: Urgency;
  photoCount: number;
  repairType: 'in_house' | 'external' | null;
  status: 'pending_review' | 'in_progress' | 'sent_external' | 'completed' | 'unrepairable';
  assignedTo: number | null;
  assignedToName: string | null;
  vendorId: number | null;
  vendorName: string | null;
  cost?: number | null;
  completedAt: string | null;
  resultDetail: string | null;
}

interface RepairRecordRow {
  id: number;
  status: string;
  detail: string | null;
  cost?: number | null;
  recordedBy: string | null;
  recordedAt: string;
}

const STATUS_TONE: Record<string, 'amber' | 'blue' | 'green' | 'red' | 'slate'> = {
  pending_review: 'amber',
  in_progress: 'blue',
  sent_external: 'amber',
  completed: 'green',
  unrepairable: 'red',
};

export default function RepairsPage() {
  const { user, can } = useAuth();
  const [params, setParams] = useSearchParams();
  const canReport = can('repair.report');
  const canManage = can('repair.manage');
  const readAll = can('repair.read_all');
  const showCost = can('repair.cost.read');

  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [status, setStatus] = useState('');
  const [repairType, setRepairType] = useState('');
  const [urgency, setUrgency] = useState('');
  const [page, setPage] = useState(1);

  const [modal, setModal] = useState<
    | { type: 'report'; presetAssetId?: number }
    | { type: 'detail'; id: number }
    | { type: 'manage'; row: RepairItem }
    | null
  >(null);

  useEffect(() => {
    const preset = Number(params.get('reportAssetId'));
    if (preset && canReport) {
      setModal({ type: 'report', presetAssetId: preset });
      setParams({});
    }
  }, [params, canReport, setParams]);

  const list = useFetch(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (q) p.set('search', q);
    if (status) p.set('status', status);
    if (repairType) p.set('repairType', repairType);
    if (urgency) p.set('urgency', urgency);
    return api<{ items: RepairItem[]; pagination: PageInfo }>(`/repairs?${p}`);
  }, [q, status, repairType, urgency, page]);

  const rows = list.data?.items ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">แจ้งซ่อมและประวัติการซ่อมบำรุง (Repair Management)</h2>
          <p className="text-xs text-slate-500">รองรับการซ่อมภายใน (In-house) และการส่งซ่อมร้าน/บริษัทภายนอก (External)</p>
        </div>
        {canReport && (
          <button className="btn-primary" onClick={() => setModal({ type: 'report' })}>+ แจ้งซ่อมอุปกรณ์</button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <input
          className="input max-w-xs"
          placeholder="ค้นหา เลขซ่อม / รหัสทรัพย์สิน / อาการ"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <select className="input max-w-[13rem]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">ทุกสถานะ</option>
          {Object.entries(REPAIR_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="input max-w-[14rem]" value={repairType} onChange={(e) => { setRepairType(e.target.value); setPage(1); }}>
          <option value="">ทุกประเภทการซ่อม</option>
          {Object.entries(REPAIR_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="input max-w-[12rem]" value={urgency} onChange={(e) => { setUrgency(e.target.value); setPage(1); }}>
          <option value="">ทุกระดับความเร่งด่วน</option>
          {Object.entries(REPAIR_URGENCY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">เลขที่ซ่อม</th>
              <th className="th">ทรัพย์สิน</th>
              {readAll && <th className="th">ผู้แจ้ง</th>}
              <th className="th">อาการเสีย</th>
              <th className="th">ประเภท / ผู้รับผิดชอบ</th>
              <th className="th">สถานะ</th>
              {showCost && <th className="th text-right">ค่าใช้จ่าย</th>}
              <th className="th text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <TableState loading={list.loading} error={list.error} empty={rows.length === 0} cols={8} />
            {!list.loading && rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="td font-mono font-medium">
                  <button className="text-brand-700 hover:underline" onClick={() => setModal({ type: 'detail', id: r.id })}>
                    {r.repairNo}
                  </button>
                  <div className="font-sans text-xs text-slate-400">{formatDateTime(r.reportedAt)}</div>
                </td>
                <td className="td">
                  <Link to={`/assets/${r.assetId}`} className="font-mono text-xs font-semibold text-brand-700 hover:underline">
                    {r.assetCode}
                  </Link>
                  <div className="text-xs text-slate-800">{r.assetName}</div>
                </td>
                {readAll && (
                  <td className="td text-xs">
                    <div>{r.reportedByName}</div>
                    <div className="text-slate-500">{r.departmentName ?? r.reportedByCode}</div>
                  </td>
                )}
                <td className="td max-w-xs text-xs">
                  <Badge tone={REPAIR_URGENCY_TONE[r.urgency]}>{REPAIR_URGENCY_LABEL[r.urgency]}</Badge>
                  {r.photoCount > 0 && <span className="ml-1 text-slate-500">รูป {r.photoCount}</span>}
                  <div className="mt-0.5 line-clamp-2">{r.symptom}</div>
                  {r.resultDetail && <div className="mt-0.5 text-slate-500">ผลซ่อม: {r.resultDetail}</div>}
                </td>
                <td className="td text-xs">
                  <div>{r.repairType ? REPAIR_TYPE_LABEL[r.repairType] : 'รอคัดแยก'}</div>
                  <div className="text-slate-500">
                    {r.vendorName ? `ร้าน: ${r.vendorName}` : r.assignedToName ? `IT: ${r.assignedToName}` : '-'}
                  </div>
                </td>
                <td className="td">
                  <Badge tone={STATUS_TONE[r.status] ?? 'slate'}>{REPAIR_STATUS_LABEL[r.status] ?? r.status}</Badge>
                </td>
                {showCost && <td className="td whitespace-nowrap text-right font-mono">{formatMoney(r.cost)}</td>}
                <td className="td whitespace-nowrap text-right">
                  <button className="btn-secondary mr-1 text-xs" onClick={() => setModal({ type: 'detail', id: r.id })}>ประวัติ</button>
                  {canManage && (
                    <button className="btn-primary py-1.5 text-xs" onClick={() => setModal({ type: 'manage', row: r })}>
                      บันทึกผลซ่อม
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.data && <Pagination info={list.data.pagination} onPage={setPage} />}
      </div>

      {modal?.type === 'report' && (
        <ReportRepairModal
          canManage={canManage}
          hasOwnEmployee={!!user?.employee}
          presetAssetId={modal.presetAssetId}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); list.reload(); }}
        />
      )}
      {modal?.type === 'detail' && <RepairDetailModal id={modal.id} showCost={showCost} onClose={() => setModal(null)} />}
      {modal?.type === 'manage' && (
        <ManageRepairModal row={modal.row} showCost={showCost}
          onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />
      )}
    </div>
  );
}

function ReportRepairModal({ canManage, hasOwnEmployee, presetAssetId, onClose, onSaved }: {
  canManage: boolean; hasOwnEmployee: boolean; presetAssetId?: number; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [assetId, setAssetId] = useState(presetAssetId ? String(presetAssetId) : '');
  const [reportedByEmployeeId, setReportedByEmployeeId] = useState('');
  const [symptom, setSymptom] = useState('');
  const [urgency, setUrgency] = useState<Urgency>('normal');
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const assets = useFetch(
    () => api<{ items: { id: number; assetCode: string; name: string; status: string; currentEmployeeName: string | null }[] }>(
      `/assets?pageSize=100${q ? `&search=${encodeURIComponent(q)}` : ''}`
    ),
    [q]
  );

  const reportableAssets = (assets.data?.items ?? []).filter((a) => a.status !== 'retired' && a.status !== 'lost');

  async function addPhotos(e: ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])];
    e.target.value = ''; // lets the same file be chosen again after removing it
    if (!files.length) return;
    if (photos.length + files.length > MAX_PHOTOS) return setErr(`แนบรูปได้ไม่เกิน ${MAX_PHOTOS} รูป`);
    setPreparing(true); setErr('');
    try {
      const ready = await Promise.all(files.map(shrinkPhoto));
      setPhotos((cur) => [...cur, ...ready]);
    } catch (ex) { setErr((ex as Error).message); }
    finally { setPreparing(false); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!assetId) return setErr('กรุณาเลือกอุปกรณ์ที่ต้องการแจ้งซ่อม');
    if (canManage && !hasOwnEmployee && !reportedByEmployeeId) return setErr('กรุณาเลือกพนักงานผู้แจ้งซ่อม');
    if (!symptom.trim()) return setErr('กรุณาระบุอาการเสีย');

    setBusy(true); setErr('');
    try {
      const form = new FormData();
      form.append('data', JSON.stringify({
        assetId: Number(assetId),
        ...(reportedByEmployeeId ? { reportedByEmployeeId: Number(reportedByEmployeeId) } : {}),
        symptom: symptom.trim(),
        urgency,
      }));
      photos.forEach((p, i) => form.append('photos', p, `photo${i + 1}.jpg`));
      await api('/repairs', { method: 'POST', body: form });
      toast('success', 'ส่งใบแจ้งซ่อมเรียบร้อยแล้ว');
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title="แจ้งซ่อมอุปกรณ์ IT" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        {canManage && !hasOwnEmployee && (
          <EmployeePicker label="ผู้แจ้งซ่อม *" value={reportedByEmployeeId} onChange={setReportedByEmployeeId} />
        )}
        {canManage && (
          <Field label="ค้นหาทรัพย์สิน">
            <input className="input" placeholder="พิมพ์รหัสหรือชื่ออุปกรณ์..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </Field>
        )}
        <Field label="เลือกอุปกรณ์ที่ชำรุด *">
          <select className="input" value={assetId} onChange={(e) => setAssetId(e.target.value)}>
            <option value="">- เลือกอุปกรณ์ -</option>
            {reportableAssets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.assetCode} - {a.name}{a.currentEmployeeName ? ` (${a.currentEmployeeName})` : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field label="อาการเสีย / ปัญหาที่พบ *">
          <textarea rows={3} className="input" value={symptom} onChange={(e) => setSymptom(e.target.value)}
            placeholder="ระบุอาการเสียอย่างละเอียด เช่น หน้าจอกะพริบ เปิดเครื่องไม่ติด แบตเตอรี่เสื่อม..." />
        </Field>
        <Field label="ความเร่งด่วน">
          <select className="input" value={urgency} onChange={(e) => setUrgency(e.target.value as Urgency)}>
            {Object.entries(REPAIR_URGENCY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <div>
          <Field label={`รูปอาการเสีย (ไม่บังคับ ไม่เกิน ${MAX_PHOTOS} รูป)`}>
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="input" disabled={preparing || photos.length >= MAX_PHOTOS} onChange={addPhotos} />
          </Field>
          {preparing && <p className="mt-1 text-xs text-slate-500">กำลังเตรียมรูป...</p>}
          {photos.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {photos.map((p, i) => (
                <div key={i} className="text-center">
                  <BlobImage blob={p} alt={`รูปที่ ${i + 1}`} />
                  <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => setPhotos(photos.filter((x) => x !== p))}>ลบรูป</button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy || preparing}>{busy ? 'กำลังบันทึก...' : 'ส่งแจ้งซ่อม'}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Thumbnail that opens the full picture in a new tab. */
function BlobImage({ blob, alt }: { blob: Blob; alt: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer" title="เปิดรูปขนาดเต็ม">
      <img src={url} alt={alt} className="h-24 w-24 rounded-lg border border-slate-200 object-cover" />
    </a>
  );
}

function RepairPhoto({ repairId, photoId, index }: { repairId: number; photoId: number; index: number }) {
  const photo = useFetch(() => api<Blob>(`/repairs/${repairId}/photos/${photoId}`), [repairId, photoId]);
  if (photo.error) return <div className="text-xs text-red-600">{photo.error}</div>;
  return photo.data ? <BlobImage blob={photo.data} alt={`รูปอาการเสีย ${index}`} /> : <div className="h-24 w-24 animate-pulse rounded-lg bg-slate-200" />;
}

function ManageRepairModal({ row, showCost, onClose, onSaved }: {
  row: RepairItem; showCost: boolean; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [status, setStatus] = useState<RepairItem['status']>(row.status === 'pending_review' ? 'in_progress' : row.status);
  const [repairType, setRepairType] = useState<'in_house' | 'external'>(row.repairType ?? 'in_house');
  const [urgency, setUrgency] = useState<Urgency>(row.urgency);
  const [assignedTo, setAssignedTo] = useState(row.assignedTo ? String(row.assignedTo) : '');
  const [vendorId, setVendorId] = useState(row.vendorId ? String(row.vendorId) : '');
  const [newVendorName, setNewVendorName] = useState('');
  const [cost, setCost] = useState(row.cost != null ? String(row.cost) : '');
  const [resultDetail, setResultDetail] = useState(row.resultDetail ?? '');
  const [progressNote, setProgressNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const vendors = useFetch(() => api<{ items: { id: number; name: string; contact: string | null }[] }>('/repairs/vendors'), []);
  const techs = useFetch(() => api<{ items: { id: number; username: string; employeeName: string | null }[] }>('/repairs/technicians'), []);

  async function quickAddVendor() {
    if (!newVendorName.trim()) return;
    try {
      const v = await api<{ id: number }>('/repairs/vendors', { method: 'POST', body: { name: newVendorName.trim() } });
      setNewVendorName('');
      vendors.reload();
      setVendorId(String(v.id));
      toast('success', 'เพิ่มร้านซ่อมแล้ว');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'เพิ่มร้านซ่อมไม่สำเร็จ');
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const effectiveType = status === 'sent_external' ? 'external' : repairType;
    if (effectiveType === 'external' && !vendorId) return setErr('กรุณาเลือกร้านหรือบริษัทที่ส่งซ่อม');
    if ((status === 'completed' || status === 'unrepairable') && !resultDetail.trim()) {
      return setErr('กรุณาระบุรายละเอียดผลการซ่อมก่อนปิดงาน');
    }

    setBusy(true); setErr('');
    try {
      const body: Record<string, unknown> = {
        status,
        urgency,
        repairType: effectiveType,
        assignedTo: assignedTo ? Number(assignedTo) : null,
        vendorId: effectiveType === 'external' && vendorId ? Number(vendorId) : null,
        resultDetail: resultDetail.trim() || null,
        progressNote: progressNote.trim() || null,
      };
      if (showCost) body.cost = cost !== '' ? Number(cost) : null;

      await api(`/repairs/${row.id}`, { method: 'PATCH', body });
      toast('success', 'บันทึกผลการดำเนินการซ่อมแล้ว');
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'บันทึกไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title={`บันทึกการซ่อม ${row.repairNo} (${row.assetCode})`} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3 text-sm">
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        <div className="rounded-lg bg-slate-50 p-3 text-xs">
          <div><strong>อุปกรณ์:</strong> {row.assetName} ({row.assetCode})</div>
          <div><strong>ผู้แจ้ง:</strong> {row.reportedByName} • <strong>อาการ:</strong> {row.symptom}</div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="สถานะการซ่อม *">
            <select
              className="input"
              value={status}
              onChange={(e) => {
                const v = e.target.value as RepairItem['status'];
                setStatus(v);
                if (v === 'sent_external') setRepairType('external');
              }}
            >
              {Object.entries(REPAIR_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="ประเภทการซ่อม *">
            <select className="input" value={status === 'sent_external' ? 'external' : repairType} onChange={(e) => setRepairType(e.target.value as any)}>
              <option value="in_house">ซ่อมภายใน (In-house Repair)</option>
              <option value="external">ส่งซ่อมภายนอก (External Repair)</option>
            </select>
          </Field>

          <Field label="ความเร่งด่วน">
            <select className="input" value={urgency} onChange={(e) => setUrgency(e.target.value as Urgency)}>
              {Object.entries(REPAIR_URGENCY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>

          <Field label="ผู้ดำเนินการ (IT Support)">
            <select className="input" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>
              <option value="">- ระบบกำหนดเป็นบัญชีปัจจุบัน -</option>
              {techs.data?.items.map((t) => (
                <option key={t.id} value={t.id}>{t.username}{t.employeeName ? ` (${t.employeeName})` : ''}</option>
              ))}
            </select>
          </Field>

          {showCost && (
            <Field label="ค่าใช้จ่ายในการซ่อม (บาท)">
              <input type="number" step="0.01" min="0" className="input font-mono" value={cost} onChange={(e) => setCost(e.target.value)} />
            </Field>
          )}
        </div>

        {(repairType === 'external' || status === 'sent_external') && (
          <div className="rounded-lg border border-slate-200 p-3">
            <Field label="ร้านค้าหรือบริษัทที่ส่งซ่อม *">
              <select className="input" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                <option value="">- เลือกร้าน/ศูนย์บริการ -</option>
                {vendors.data?.items.map((v) => <option key={v.id} value={v.id}>{v.name}{v.contact ? ` (${v.contact})` : ''}</option>)}
              </select>
            </Field>
            <div className="mt-2 flex gap-2">
              <input className="input py-1.5 text-xs" placeholder="เพิ่มร้าน/ศูนย์บริการใหม่..." value={newVendorName} onChange={(e) => setNewVendorName(e.target.value)} />
              <button type="button" className="btn-secondary whitespace-nowrap text-xs" onClick={quickAddVendor}>+ เพิ่มร้าน</button>
            </div>
          </div>
        )}

        <Field label={`รายละเอียดผลการซ่อม ${(status === 'completed' || status === 'unrepairable') ? '*' : ''}`}>
          <textarea rows={2} className="input" value={resultDetail} onChange={(e) => setResultDetail(e.target.value)}
            placeholder="ระบุสาเหตุ การแก้ไข อะไหล่ที่เปลี่ยน หรือเหตุผลที่ซ่อมไม่ได้..." />
        </Field>
        <Field label="บันทึกความคืบหน้าเพิ่มเติม (เก็บใน Timeline ทุกครั้ง)">
          <input className="input" value={progressNote} onChange={(e) => setProgressNote(e.target.value)} placeholder="เช่น รออะไหล่ 3 วันทำการ" />
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}</button>
        </div>
      </form>
    </Modal>
  );
}

function RepairDetailModal({ id, showCost, onClose }: { id: number; showCost: boolean; onClose: () => void }) {
  const detail = useFetch(() => api<{ repair: RepairItem; photoIds: number[]; records: RepairRecordRow[] }>(`/repairs/${id}`), [id]);

  return (
    <Modal title="ประวัติและรายละเอียดการซ่อม" onClose={onClose} wide>
      {detail.loading && <div className="py-6 text-center text-sm text-slate-500">กำลังโหลด...</div>}
      {detail.error && <div className="py-6 text-center text-sm text-red-600">{detail.error}</div>}
      {detail.data && (
        <div className="space-y-4 text-sm">
          <dl className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-xs sm:grid-cols-3">
            <div><dt className="text-slate-500">เลขที่ใบแจ้งซ่อม</dt><dd className="font-mono font-semibold">{detail.data.repair.repairNo}</dd></div>
            <div><dt className="text-slate-500">ทรัพย์สิน</dt><dd className="font-medium">{detail.data.repair.assetCode} – {detail.data.repair.assetName}</dd></div>
            <div><dt className="text-slate-500">สถานะปัจจุบัน</dt>
              <dd><Badge tone={STATUS_TONE[detail.data.repair.status] ?? 'slate'}>{REPAIR_STATUS_LABEL[detail.data.repair.status]}</Badge></dd>
            </div>
            <div><dt className="text-slate-500">ผู้แจ้งซ่อม</dt><dd>{detail.data.repair.reportedByName}</dd></div>
            <div><dt className="text-slate-500">วันที่แจ้ง</dt><dd>{formatDateTime(detail.data.repair.reportedAt)}</dd></div>
            <div><dt className="text-slate-500">วันที่ซ่อมเสร็จ</dt><dd>{formatDateTime(detail.data.repair.completedAt)}</dd></div>
            <div><dt className="text-slate-500">ประเภทการซ่อม</dt><dd>{detail.data.repair.repairType ? REPAIR_TYPE_LABEL[detail.data.repair.repairType] : '-'}</dd></div>
            <div><dt className="text-slate-500">ร้าน / ผู้ดำเนินการ</dt><dd>{detail.data.repair.vendorName ?? detail.data.repair.assignedToName ?? '-'}</dd></div>
            {showCost && <div><dt className="text-slate-500">ค่าใช้จ่าย</dt><dd className="font-mono font-semibold">{formatMoney(detail.data.repair.cost)}</dd></div>}
            <div><dt className="text-slate-500">ความเร่งด่วน</dt>
              <dd><Badge tone={REPAIR_URGENCY_TONE[detail.data.repair.urgency]}>{REPAIR_URGENCY_LABEL[detail.data.repair.urgency]}</Badge></dd>
            </div>
            <div className="col-span-2 sm:col-span-3"><dt className="text-slate-500">อาการเสีย</dt><dd>{detail.data.repair.symptom}</dd></div>
            <div className="col-span-2 sm:col-span-3"><dt className="text-slate-500">รายละเอียดผลการซ่อม</dt><dd>{detail.data.repair.resultDetail ?? '-'}</dd></div>
          </dl>

          {detail.data.photoIds.length > 0 && (
            <div>
              <h4 className="mb-2 text-xs font-semibold text-slate-500">รูปอาการเสีย (กดเพื่อดูขนาดเต็ม)</h4>
              <div className="flex flex-wrap gap-2">
                {detail.data.photoIds.map((pid, i) => <RepairPhoto key={pid} repairId={id} photoId={pid} index={i + 1} />)}
              </div>
            </div>
          )}

          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase text-slate-500">บันทึกประวัติการดำเนินการซ่อม (Timeline)</h4>
            <div className="space-y-2 border-l-2 border-brand-600 pl-3">
              {detail.data.records.map((rec) => (
                <div key={rec.id} className="text-xs">
                  <div className="flex items-center gap-2">
                    <Badge tone={STATUS_TONE[rec.status] ?? 'slate'}>{REPAIR_STATUS_LABEL[rec.status] ?? rec.status}</Badge>
                    <span className="text-slate-500">{formatDateTime(rec.recordedAt)} • โดย {rec.recordedBy ?? '-'}</span>
                    {showCost && rec.cost != null && <span className="font-mono text-slate-700">({formatMoney(rec.cost)})</span>}
                  </div>
                  <div className="mt-0.5 text-slate-700">{rec.detail}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
