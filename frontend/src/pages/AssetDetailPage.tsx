import { FormEvent, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useFetch } from '../lib/hooks';
import { useToast } from '../lib/toast';
import {
  ASSET_STATUS_LABEL,
  ASSET_STATUS_TONE,
  DISPOSAL_REASON_LABEL,
  REPAIR_STATUS_LABEL,
  REPAIR_TYPE_LABEL,
  formatDate,
  formatDateTime,
  formatMoney,
  todayLocal,
} from '../lib/format';
import { EmployeePicker } from '../components/EmployeePicker';
import { HandoverButton } from '../components/HandoverButton';
import { Badge, Field, Modal } from '../components/ui';
import { BarcodePrintModal, BarcodeSvg, QrSvg } from '../components/BarcodeTools';
import { AssetFormModal, AssetItem, CategoryOption, DeptOption, LocationOption } from './AssetsPage';

interface AssignmentRow {
  id: number;
  type: 'permanent' | 'borrow';
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  assignedAt: string;
  returnedAt: string | null;
  assignedBy: string | null;
  note: string | null;
}

interface StatusHistoryRow {
  id: number;
  fromStatus: string | null;
  toStatus: string;
  note: string | null;
  changedBy: string | null;
  changedAt: string;
}

interface RepairRow {
  id: number;
  repairNo: string;
  reportedAt: string;
  reportedByName: string;
  symptom: string;
  repairType: string | null;
  status: string;
  vendorName: string | null;
  cost?: number | null;
  completedAt: string | null;
  resultDetail: string | null;
}

interface DisposalInfo {
  id: number;
  disposalDate: string;
  reason: string;
  conditionNote: string;
  approvedBy: string | null;
  createdAt: string;
}

interface DetailResponse {
  asset: AssetItem;
  companyName: string;
  assignments: AssignmentRow[];
  statusHistory: StatusHistoryRow[];
  repairs: RepairRow[];
  disposal: DisposalInfo | null;
}

export default function AssetDetailPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const canManage = can('asset.manage');
  const canBarcode = can('barcode.manage');
  const canLifecycle = can('lifecycle.manage');
  const showPrice = can('asset.price.read');
  const showRepairCost = can('repair.cost.read');
  const canReportRepair = can('repair.report');

  const [tab, setTab] = useState<'assignments' | 'status' | 'repairs'>('assignments');
  const [modal, setModal] = useState<'edit' | 'assign' | 'return' | 'status' | 'dispose' | 'print' | null>(null);

  const detail = useFetch(() => api<DetailResponse>(`/assets/${id}`), [id]);
  const cats = useFetch(() => (canManage ? api<{ items: CategoryOption[] }>('/assets/categories') : Promise.resolve({ items: [] })), [canManage]);
  const locs = useFetch(() => (canManage ? api<{ items: LocationOption[] }>('/assets/locations') : Promise.resolve({ items: [] })), [canManage]);
  const depts = useFetch(() => (canManage ? api<{ items: DeptOption[] }>('/departments') : Promise.resolve({ items: [] })), [canManage]);

  if (detail.loading) return <div className="py-12 text-center text-slate-500">กำลังโหลดข้อมูลทรัพย์สิน...</div>;
  if (detail.error || !detail.data) {
    return (
      <div className="rounded-xl border border-red-200 bg-white p-8 text-center">
        <p className="mb-3 text-red-600">{detail.error || 'ไม่พบข้อมูลทรัพย์สิน'}</p>
        <Link to="/assets" className="btn-secondary">กลับหน้ารายการทรัพย์สิน</Link>
      </div>
    );
  }

  const { asset, companyName, assignments, statusHistory, repairs, disposal } = detail.data;
  const openAssignment = assignments.find((a) => !a.returnedAt);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link to="/assets" className="text-xs text-brand-600 hover:underline">← กลับหน้ารายการทรัพย์สิน</Link>
          <div className="mt-1 flex items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900">{asset.name}</h2>
            <Badge tone={ASSET_STATUS_TONE[asset.status] ?? 'slate'}>{ASSET_STATUS_LABEL[asset.status] ?? asset.status}</Badge>
          </div>
          <p className="font-mono text-xs text-slate-500">Asset ID: {asset.assetCode} • หมวดหมู่: {asset.categoryName}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canManage && asset.status === 'available' && (
            <button className="btn-primary" onClick={() => setModal('assign')}>มอบหมายผู้ครอบครอง</button>
          )}
          {canManage && openAssignment?.type === 'permanent' && (
            <button className="btn-primary" onClick={() => setModal('return')}>รับคืนทรัพย์สิน</button>
          )}
          {canManage && asset.status !== 'retired' && asset.status !== 'borrowed' && (
            <button className="btn-secondary" onClick={() => setModal('status')}>ปรับสถานะ / สถานที่</button>
          )}
          {canManage && asset.status !== 'retired' && (
            <button className="btn-secondary" onClick={() => setModal('edit')}>แก้ไขข้อมูล</button>
          )}
          {canReportRepair && asset.status !== 'retired' && (
            <button className="btn-secondary" onClick={() => nav(`/repairs?reportAssetId=${asset.id}`)}>แจ้งซ่อมอุปกรณ์นี้</button>
          )}
          {canLifecycle && asset.status !== 'retired' && !asset.currentEmployeeId && asset.status !== 'borrowed' && (
            <button className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-100"
              onClick={() => setModal('dispose')}>
              ประเมิน / ปลดระวาง
            </button>
          )}
        </div>
      </div>

      {disposal && (
        <div className="rounded-xl border border-slate-300 bg-slate-100 p-4 text-sm">
          <div className="font-semibold text-slate-800">ทรัพย์สินนี้ถูกปลดระวางแล้ว</div>
          <div className="mt-1 grid grid-cols-1 gap-2 text-xs text-slate-700 sm:grid-cols-3">
            <div>วันที่ปลดระวาง: <strong>{formatDate(disposal.disposalDate)}</strong></div>
            <div>สาเหตุ: <strong>{DISPOSAL_REASON_LABEL[disposal.reason] ?? disposal.reason}</strong></div>
            <div>ผู้บันทึกอนุมัติ: <strong>{disposal.approvedBy ?? '-'}</strong></div>
          </div>
          <div className="mt-1 text-xs text-slate-600">ผลประเมินสภาพ: {disposal.conditionNote}</div>
        </div>
      )}

      {!disposal && (asset.lifecycleState === 'nearing_eol' || asset.lifecycleState === 'past_eol' || asset.hasUnrepairableRecord) && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <div className="font-semibold">แจ้งเตือนวงจรอายุทรัพย์สิน (สำหรับเจ้าหน้าที่ IT ตรวจสอบสภาพ)</div>
          <p className="mt-0.5 text-xs">
            {asset.hasUnrepairableRecord
              ? 'อุปกรณ์นี้มีประวัติแจ้งซ่อมที่ไม่สามารถซ่อมได้ กรุณาประเมินสภาพเพื่อพิจารณาปลดระวาง (ระบบไม่ปลดระวางอัตโนมัติ)'
              : asset.lifecycleState === 'past_eol'
                ? 'อุปกรณ์นี้ครบกำหนดอายุการใช้งานแล้ว กรุณาตรวจสอบสภาพจริงก่อนใช้งานต่อหรือดำเนินการปลดระวาง'
                : `อุปกรณ์นี้ใกล้ครบอายุการใช้งาน (เหลืออีก ${asset.lifeDaysLeft} วัน)`}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
          <h3 className="mb-3 font-semibold text-slate-800">ข้อมูลทรัพย์สิน</h3>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2">
            <div><dt className="text-xs text-slate-500">รหัสทรัพย์สิน (Asset ID)</dt><dd className="font-mono font-semibold">{asset.assetCode}</dd></div>
            <div><dt className="text-xs text-slate-500">ประเภท (Category)</dt><dd>{asset.categoryName}</dd></div>
            <div><dt className="text-xs text-slate-500">ยี่ห้อ / รุ่น</dt><dd>{[asset.brand, asset.model].filter(Boolean).join(' ') || '-'}</dd></div>
            <div><dt className="text-xs text-slate-500">Serial Number</dt><dd className="font-mono">{asset.serialNumber ?? '-'}</dd></div>
            <div><dt className="text-xs text-slate-500">ผู้ครอบครองปัจจุบัน</dt>
              <dd className="font-medium">{asset.currentEmployeeName ? `${asset.currentEmployeeName} (${asset.currentEmployeeCode})` : 'ไม่มีผู้ครอบครอง'}</dd>
            </div>
            <div><dt className="text-xs text-slate-500">แผนก / สถานที่ตั้ง</dt>
              <dd>{[asset.departmentName, asset.locationName].filter(Boolean).join(' • ') || '-'}</dd>
            </div>
            <div><dt className="text-xs text-slate-500">วันที่ซื้อ</dt><dd>{formatDate(asset.purchaseDate)}</dd></div>
            {showPrice && <div><dt className="text-xs text-slate-500">ราคาซื้อ</dt><dd className="font-mono font-semibold">{formatMoney(asset.purchasePrice)}</dd></div>}
            <div className="rounded-lg bg-slate-50 p-2.5">
              <dt className="text-xs text-slate-500">การรับประกัน (Warranty)</dt>
              <dd className="font-medium">
                {formatDate(asset.warrantyStartDate)} – {formatDate(asset.warrantyEndDate)}{' '}
                {asset.warrantyState === 'expiring_soon' && <Badge tone="amber">เหลือ {asset.warrantyDaysLeft} วัน</Badge>}
                {asset.warrantyState === 'expired' && <Badge tone="slate">หมดประกัน</Badge>}
              </dd>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5">
              <dt className="text-xs text-slate-500">อายุการใช้งาน (Useful Life)</dt>
              <dd className="font-medium">
                {asset.usefulLifeMonths ? `${asset.usefulLifeMonths} เดือน (ครบ ${formatDate(asset.endOfLifeDate)})` : '-'}{' '}
                {asset.lifecycleState === 'nearing_eol' && <Badge tone="amber">เหลือ {asset.lifeDaysLeft} วัน</Badge>}
                {asset.lifecycleState === 'past_eol' && <Badge tone="red">เกินกำหนด</Badge>}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-slate-500">รายละเอียดเพิ่มเติม</dt>
              <dd className="whitespace-pre-line text-slate-700">{asset.description || '-'}</dd>
            </div>
          </dl>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-center shadow-sm">
          <div>
            <h3 className="mb-1 font-semibold text-slate-800">Barcode / QR Code ประจำทรัพย์สิน</h3>
            <p className="mb-3 text-xs text-slate-500">{companyName}</p>
            <div className="rounded-lg border border-slate-200 p-3">
              <div className="truncate text-xs font-semibold text-slate-700">{asset.name}</div>
              <BarcodeSvg value={asset.assetCode} height={48} width={1.7} />
              <QrSvg value={asset.assetCode} size={112} />
            </div>
          </div>
          {canBarcode && (
            <button className="btn-secondary mt-4 w-full" onClick={() => setModal('print')}>
              พิมพ์สติกเกอร์ Barcode / QR Code
            </button>
          )}
        </div>
      </div>

      {/* History Tabs */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex border-b border-slate-200 px-4 pt-3 text-sm">
          <button
            className={`mr-4 border-b-2 pb-2.5 font-medium ${tab === 'assignments' ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            onClick={() => setTab('assignments')}
          >
            ประวัติผู้ครอบครอง ({assignments.length})
          </button>
          <button
            className={`mr-4 border-b-2 pb-2.5 font-medium ${tab === 'status' ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            onClick={() => setTab('status')}
          >
            ประวัติสถานะ ({statusHistory.length})
          </button>
          <button
            className={`border-b-2 pb-2.5 font-medium ${tab === 'repairs' ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            onClick={() => setTab('repairs')}
          >
            ประวัติการซ่อม ({repairs.length})
          </button>
        </div>

        <div className="overflow-x-auto">
          {tab === 'assignments' && (
            <table className="w-full">
              <thead className="bg-slate-50">
                <tr><th className="th">ประเภท</th><th className="th">พนักงาน</th><th className="th">วันที่รับมอบ</th><th className="th">วันที่คืน</th><th className="th">ผู้ดำเนินการ</th><th className="th">หมายเหตุ</th>{canManage && <th className="th">เอกสาร</th>}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {assignments.length === 0 && <tr><td colSpan={canManage ? 7 : 6} className="py-8 text-center text-sm text-slate-500">ยังไม่มีประวัติการมอบหมาย</td></tr>}
                {assignments.map((r) => (
                  <tr key={r.id}>
                    <td className="td"><Badge tone={r.type === 'borrow' ? 'amber' : 'blue'}>{r.type === 'borrow' ? 'ยืมชั่วคราว' : 'ประจำตำแหน่ง'}</Badge></td>
                    <td className="td">{r.employeeName} ({r.employeeCode})</td>
                    <td className="td">{formatDateTime(r.assignedAt)}</td>
                    <td className="td">{r.returnedAt ? formatDateTime(r.returnedAt) : <Badge tone="green">กำลังถือครอง</Badge>}</td>
                    <td className="td">{r.assignedBy ?? '-'}</td>
                    <td className="td">{r.note ?? '-'}</td>
                    {canManage && <td className="td">{r.type === 'permanent' ? <HandoverButton target={{ assignmentId: r.id }} /> : '-'}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'status' && (
            <table className="w-full">
              <thead className="bg-slate-50">
                <tr><th className="th">วัน-เวลา</th><th className="th">จากสถานะ</th><th className="th">เป็นสถานะ</th><th className="th">ผู้ดำเนินการ</th><th className="th">หมายเหตุ</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {statusHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="td">{formatDateTime(h.changedAt)}</td>
                    <td className="td">{h.fromStatus ? ASSET_STATUS_LABEL[h.fromStatus] ?? h.fromStatus : '-'}</td>
                    <td className="td"><Badge tone={ASSET_STATUS_TONE[h.toStatus] ?? 'slate'}>{ASSET_STATUS_LABEL[h.toStatus] ?? h.toStatus}</Badge></td>
                    <td className="td">{h.changedBy ?? '-'}</td>
                    <td className="td">{h.note ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'repairs' && (
            <table className="w-full">
              <thead className="bg-slate-50">
                <tr>
                  <th className="th">เลขที่ซ่อม</th><th className="th">วันที่แจ้ง</th><th className="th">ผู้แจ้ง</th><th className="th">อาการเสีย</th>
                  <th className="th">ประเภท / ร้านซ่อม</th><th className="th">สถานะ</th>
                  {showRepairCost && <th className="th text-right">ค่าใช้จ่าย</th>}
                  <th className="th">ผลการซ่อม</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {repairs.length === 0 && <tr><td colSpan={8} className="py-8 text-center text-sm text-slate-500">ไม่มีประวัติการซ่อม</td></tr>}
                {repairs.map((r) => (
                  <tr key={r.id}>
                    <td className="td font-mono">{r.repairNo}</td>
                    <td className="td">{formatDateTime(r.reportedAt)}</td>
                    <td className="td">{r.reportedByName}</td>
                    <td className="td">{r.symptom}</td>
                    <td className="td">{r.repairType ? REPAIR_TYPE_LABEL[r.repairType] : '-'}{r.vendorName ? ` (${r.vendorName})` : ''}</td>
                    <td className="td"><Badge tone={r.status === 'completed' ? 'green' : r.status === 'unrepairable' ? 'red' : 'amber'}>{REPAIR_STATUS_LABEL[r.status] ?? r.status}</Badge></td>
                    {showRepairCost && <td className="td text-right font-mono">{formatMoney(r.cost)}</td>}
                    <td className="td">{r.resultDetail ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {modal === 'edit' && (
        <AssetFormModal
          asset={asset}
          categories={cats.data?.items ?? []}
          locations={locs.data?.items ?? []}
          departments={depts.data?.items ?? []}
          showPrice={showPrice}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); detail.reload(); }}
        />
      )}

      {modal === 'assign' && (
        <AssignModal assetId={asset.id} locations={locs.data?.items ?? []} defaultLocationId={asset.locationId}
          onClose={() => setModal(null)} onSaved={() => { setModal(null); detail.reload(); }} />
      )}

      {modal === 'return' && (
        <ReturnModal assetId={asset.id} locations={locs.data?.items ?? []} defaultLocationId={asset.locationId}
          onClose={() => setModal(null)} onSaved={() => { setModal(null); detail.reload(); }} />
      )}

      {modal === 'status' && (
        <StatusModal asset={asset} locations={locs.data?.items ?? []}
          onClose={() => setModal(null)} onSaved={() => { setModal(null); detail.reload(); }} />
      )}

      {modal === 'dispose' && (
        <DisposeModal asset={asset} onClose={() => setModal(null)} onSaved={() => { setModal(null); detail.reload(); }} />
      )}

      {modal === 'print' && (
        <BarcodePrintModal
          companyName={companyName}
          items={[{
            id: asset.id,
            assetCode: asset.assetCode,
            name: asset.name,
            categoryName: asset.categoryName,
            serialNumber: asset.serialNumber,
            departmentName: asset.departmentName,
            locationName: asset.locationName,
          }]}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}

function AssignModal({ assetId, locations, defaultLocationId, onClose, onSaved }: {
  assetId: number; locations: LocationOption[]; defaultLocationId: number | null; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [employeeId, setEmployeeId] = useState('');
  const [locationId, setLocationId] = useState(defaultLocationId ? String(defaultLocationId) : '');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!employeeId) return setErr('กรุณาเลือกพนักงาน');
    setBusy(true); setErr('');
    try {
      await api(`/assets/${assetId}/assign`, {
        method: 'POST',
        body: { employeeId: Number(employeeId), locationId: locationId ? Number(locationId) : null, note: note || null },
      });
      toast('success', 'มอบหมายผู้ครอบครองสำเร็จ');
      onSaved();
    } catch (ex) {
      setErr(ex instanceof ApiError ? ex.message : 'ดำเนินการไม่สำเร็จ');
    } finally { setBusy(false); }
  }

  return (
    <Modal title="มอบหมายผู้ครอบครองทรัพย์สิน" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        <EmployeePicker label="พนักงานที่รับมอบ *" value={employeeId} onChange={setEmployeeId} />
        <Field label="สถานที่ใช้งาน">
          <select className="input" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">- ไม่ระบุ -</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </Field>
        <Field label="หมายเหตุ"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น มอบเครื่องประจำตำแหน่ง" /></Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'ยืนยันการมอบหมาย'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ReturnModal({ assetId, locations, defaultLocationId, onClose, onSaved }: {
  assetId: number; locations: LocationOption[]; defaultLocationId: number | null; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [locationId, setLocationId] = useState(defaultLocationId ? String(defaultLocationId) : '');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      await api(`/assets/${assetId}/return`, {
        method: 'POST',
        body: { locationId: locationId ? Number(locationId) : null, note: note || null },
      });
      toast('success', 'รับคืนทรัพย์สินเข้าคลังแล้ว');
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title="รับคืนทรัพย์สินจากพนักงาน" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        <Field label="สถานที่จัดเก็บหลังรับคืน">
          <select className="input" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">- ไม่ระบุ -</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </Field>
        <Field label="หมายเหตุสภาพอุปกรณ์"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น สภาพปกติ อุปกรณ์ครบ" /></Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'ยืนยันรับคืน'}</button>
        </div>
      </form>
    </Modal>
  );
}

function StatusModal({ asset, locations, onClose, onSaved }: {
  asset: AssetItem; locations: LocationOption[]; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [status, setStatus] = useState<'available' | 'repairing' | 'lost'>(
    asset.status === 'repairing' || asset.status === 'lost' ? asset.status : asset.currentEmployeeId ? 'repairing' : 'available'
  );
  const [locationId, setLocationId] = useState(asset.locationId ? String(asset.locationId) : '');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!note.trim()) return setErr('กรุณาระบุหมายเหตุ');
    setBusy(true); setErr('');
    try {
      await api(`/assets/${asset.id}/status`, {
        method: 'POST',
        body: { status, locationId: locationId ? Number(locationId) : null, note: note.trim() },
      });
      toast('success', 'ปรับปรุงสถานะทรัพย์สินแล้ว');
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title="ปรับปรุงสถานะและตำแหน่งอุปกรณ์" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        <Field label="สถานะ">
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value as any)}>
            {!asset.currentEmployeeId && <option value="available">พร้อมใช้งาน</option>}
            <option value="repairing">กำลังซ่อม / ชำรุด</option>
            <option value="lost">สูญหาย</option>
          </select>
        </Field>
        <Field label="สถานที่ตั้ง">
          <select className="input" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">- ไม่ระบุ -</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </Field>
        <Field label="หมายเหตุ *"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="ระบุเหตุผลการปรับสถานะหรือย้ายสถานที่" /></Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'บันทึก'}</button>
        </div>
      </form>
    </Modal>
  );
}

function DisposeModal({ asset, onClose, onSaved }: { asset: AssetItem; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [disposalDate, setDisposalDate] = useState(todayLocal());
  const [reason, setReason] = useState('end_of_life');
  const [conditionNote, setConditionNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!conditionNote.trim()) return setErr('กรุณาระบุผลการประเมินสภาพอุปกรณ์');
    setBusy(true); setErr('');
    try {
      await api(`/assets/${asset.id}/dispose`, {
        method: 'POST',
        body: { disposalDate, reason, conditionNote: conditionNote.trim() },
      });
      toast('success', 'บันทึกการปลดระวางทรัพย์สินแล้ว');
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title={`ประเมินสภาพและปลดระวาง ${asset.assetCode}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
          การปลดระวางไม่สามารถย้อนกลับเป็นพร้อมใช้งานได้ กรุณาตรวจสอบว่าประเมินสภาพอุปกรณ์เรียบร้อยแล้ว
        </div>
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        <Field label="วันที่ปลดระวาง *">
          <input type="date" className="input" value={disposalDate} onChange={(e) => setDisposalDate(e.target.value)} />
        </Field>
        <Field label="สาเหตุการปลดระวาง *">
          <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
            {Object.entries(DISPOSAL_REASON_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="ผลการประเมินสภาพอุปกรณ์ *">
          <textarea rows={3} className="input" value={conditionNote} onChange={(e) => setConditionNote(e.target.value)}
            placeholder="ระบุสภาพอุปกรณ์ ความคุ้มค่าในการซ่อม หรือเลขที่เอกสารอนุมัติ..." />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60" disabled={busy}>
            {busy ? 'กำลังบันทึก...' : 'ยืนยันปลดระวาง'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

