import { FormEvent, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDebounced, useFetch } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { ASSET_STATUS_LABEL, ASSET_STATUS_TONE, formatDate, formatMoney } from '../lib/format';
import { Badge, Field, Modal, PageInfo, Pagination, TableState } from '../components/ui';
import { BarcodeLabelItem, BarcodePrintModal, BarcodeScannerModal } from '../components/BarcodeTools';

export interface AssetItem {
  id: number;
  assetCode: string;
  barcode: string;
  name: string;
  categoryId: number;
  categoryCode: string;
  categoryName: string;
  brand: string | null;
  model: string | null;
  serialNumber: string | null;
  purchaseDate: string | null;
  purchasePrice?: number | null;
  warrantyStartDate: string | null;
  warrantyEndDate: string | null;
  usefulLifeMonths: number | null;
  endOfLifeDate: string | null;
  warrantyDaysLeft: number | null;
  warrantyState: 'none' | 'ok' | 'expiring_soon' | 'expired';
  lifeDaysLeft: number | null;
  lifecycleState: 'none' | 'ok' | 'nearing_eol' | 'past_eol';
  departmentId: number | null;
  departmentName: string | null;
  locationId: number | null;
  locationName: string | null;
  currentEmployeeId: number | null;
  currentEmployeeCode: string | null;
  currentEmployeeName: string | null;
  status: string;
  description: string | null;
  hasUnrepairableRecord: boolean;
}

export interface CategoryOption { id: number; code: string; name: string }
export interface LocationOption { id: number; name: string }
export interface DeptOption { id: number; name: string }

export default function AssetsPage() {
  const { can } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const canManage = can('asset.manage');
  const canBarcode = can('barcode.manage');
  const showPrice = can('asset.price.read');
  const readAll = can('asset.read');

  const [search, setSearch] = useState(params.get('search') ?? '');
  const q = useDebounced(search);
  const [categoryId, setCategoryId] = useState(params.get('categoryId') ?? '');
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [departmentId, setDepartmentId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [lifecycle, setLifecycle] = useState(params.get('lifecycle') ?? '');
  const [page, setPage] = useState(1);

  const [selected, setSelected] = useState<number[]>([]);
  const [editing, setEditing] = useState<AssetItem | 'new' | null>(null);
  const [scanning, setScanning] = useState(false);
  const [printData, setPrintData] = useState<{ companyName: string; items: BarcodeLabelItem[] } | null>(null);
  const [printBusy, setPrintBusy] = useState(false);

  const cats = useFetch(() => api<{ items: CategoryOption[] }>('/assets/categories'), []);
  const locs = useFetch(() => api<{ items: LocationOption[] }>('/assets/locations'), []);
  const depts = useFetch(
    () => (readAll ? api<{ items: DeptOption[] }>('/departments') : Promise.resolve({ items: [] })),
    [readAll]
  );

  const list = useFetch(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (q) p.set('search', q);
    if (categoryId) p.set('categoryId', categoryId);
    if (status) p.set('status', status);
    if (departmentId) p.set('departmentId', departmentId);
    if (locationId) p.set('locationId', locationId);
    if (lifecycle) p.set('lifecycle', lifecycle);
    return api<{ items: AssetItem[]; pagination: PageInfo }>(`/assets?${p}`);
  }, [q, categoryId, status, departmentId, locationId, lifecycle, page]);

  const rows = list.data?.items ?? [];
  const allChecked = rows.length > 0 && rows.every((r) => selected.includes(r.id));

  function toggleAll() {
    if (allChecked) setSelected((s) => s.filter((id) => !rows.some((r) => r.id === id)));
    else setSelected((s) => Array.from(new Set([...s, ...rows.map((r) => r.id)])));
  }

  function toggleOne(id: number) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  async function openBatchPrint() {
    if (!selected.length) return;
    setPrintBusy(true);
    try {
      const d = await api<{ companyName: string; items: BarcodeLabelItem[] }>('/assets/barcodes', {
        method: 'POST',
        body: { assetIds: selected },
      });
      setPrintData(d);
    } catch (e) {
      toast('error', e instanceof ApiError ? e.message : 'โหลดข้อมูลบาร์โค้ดไม่สำเร็จ');
    } finally {
      setPrintBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">
            {readAll ? 'จัดการทรัพย์สิน IT (Asset Management)' : 'ทรัพย์สินที่ครอบครอง (My IT Assets)'}
          </h2>
          <p className="text-xs text-slate-500">
            {readAll
              ? 'ทะเบียนทรัพย์สิน IT สำนักงานใหญ่ การรับประกัน อายุการใช้งาน และบาร์โค้ด'
              : 'รายการอุปกรณ์ IT ที่อยู่ในความรับผิดชอบของคุณ'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={() => setScanning(true)}>สแกน Barcode</button>
          {canBarcode && selected.length > 0 && (
            <button className="btn-secondary" disabled={printBusy} onClick={openBatchPrint}>
              {printBusy ? 'กำลังเตรียม...' : `พิมพ์ Barcode (${selected.length})`}
            </button>
          )}
          {canManage && (
            <button className="btn-primary" onClick={() => setEditing('new')}>+ เพิ่มทรัพย์สิน</button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <input
          className="input max-w-xs"
          placeholder="ค้นหา รหัส / ชื่อ / รุ่น / Serial / ผู้ถือครอง"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <select className="input max-w-[11rem]" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setPage(1); }}>
          <option value="">ทุกประเภท</option>
          {cats.data?.items.map((c) => <option key={c.id} value={c.id}>{c.code} - {c.name}</option>)}
        </select>
        <select className="input max-w-[11rem]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">ทุกสถานะ</option>
          {Object.entries(ASSET_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {readAll && (
          <>
            <select className="input max-w-[11rem]" value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setPage(1); }}>
              <option value="">ทุกแผนก</option>
              {depts.data?.items.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <select className="input max-w-[12rem]" value={locationId} onChange={(e) => { setLocationId(e.target.value); setPage(1); }}>
              <option value="">ทุกสถานที่</option>
              {locs.data?.items.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <select
              className="input max-w-[14rem]"
              value={lifecycle}
              onChange={(e) => {
                setLifecycle(e.target.value);
                setPage(1);
                if (!e.target.value) setParams({});
              }}
            >
              <option value="">วงจรอายุ / ประกัน: ทั้งหมด</option>
              <option value="near_warranty">ใกล้หมดประกัน</option>
              <option value="expired_warranty">หมดประกันแล้ว</option>
              <option value="near_eol">ใกล้ครบอายุการใช้งาน</option>
              <option value="past_eol">ครบอายุการใช้งานแล้ว (รอประเมิน)</option>
              <option value="unrepairable">ซ่อมไม่ได้ (รอพิจารณาปลดระวาง)</option>
            </select>
          </>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              {canBarcode && (
                <th className="th w-9">
                  <input type="checkbox" checked={allChecked} onChange={toggleAll} aria-label="เลือกทั้งหมด" />
                </th>
              )}
              <th className="th">รหัสทรัพย์สิน</th>
              <th className="th">ชื่อ / รุ่น / Serial</th>
              <th className="th">ประเภท</th>
              <th className="th">ผู้ครอบครอง / สถานที่</th>
              <th className="th">สถานะ</th>
              <th className="th">ประกัน / อายุใช้งาน</th>
              {showPrice && <th className="th text-right">ราคาซื้อ</th>}
              <th className="th text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <TableState loading={list.loading} error={list.error} empty={rows.length === 0} cols={9} />
            {!list.loading && rows.map((a) => (
              <tr key={a.id} className="hover:bg-slate-50">
                {canBarcode && (
                  <td className="td">
                    <input type="checkbox" checked={selected.includes(a.id)} onChange={() => toggleOne(a.id)} aria-label={a.assetCode} />
                  </td>
                )}
                <td className="td font-mono font-medium">
                  <Link to={`/assets/${a.id}`} className="text-brand-700 hover:underline">{a.assetCode}</Link>
                </td>
                <td className="td">
                  <div className="font-medium text-slate-900">{a.name}</div>
                  <div className="text-xs text-slate-500">
                    {[a.brand, a.model].filter(Boolean).join(' ') || '-'}
                    {a.serialNumber ? ` • SN: ${a.serialNumber}` : ''}
                  </div>
                </td>
                <td className="td">{a.categoryName}</td>
                <td className="td">
                  <div>{a.currentEmployeeName ? `${a.currentEmployeeName} (${a.currentEmployeeCode})` : <span className="text-slate-400">ไม่มีผู้ถือครอง</span>}</div>
                  <div className="text-xs text-slate-500">{[a.departmentName, a.locationName].filter(Boolean).join(' • ') || '-'}</div>
                </td>
                <td className="td">
                  <Badge tone={ASSET_STATUS_TONE[a.status] ?? 'slate'}>{ASSET_STATUS_LABEL[a.status] ?? a.status}</Badge>
                  {a.hasUnrepairableRecord && a.status !== 'retired' && (
                    <div className="mt-1"><Badge tone="red">ซ่อมไม่ได้</Badge></div>
                  )}
                </td>
                <td className="td text-xs">
                  <div>
                    ประกัน: {formatDate(a.warrantyEndDate)}{' '}
                    {a.warrantyState === 'expiring_soon' && <Badge tone="amber">ใกล้หมด</Badge>}
                    {a.warrantyState === 'expired' && <Badge tone="slate">หมดประกัน</Badge>}
                  </div>
                  <div className="mt-0.5">
                    ครบอายุ: {formatDate(a.endOfLifeDate)}{' '}
                    {a.lifecycleState === 'nearing_eol' && a.status !== 'retired' && <Badge tone="amber">ใกล้ครบอายุ</Badge>}
                    {a.lifecycleState === 'past_eol' && a.status !== 'retired' && <Badge tone="red">ครบอายุ (รอตรวจ)</Badge>}
                  </div>
                </td>
                {showPrice && <td className="td whitespace-nowrap text-right font-mono">{formatMoney(a.purchasePrice)}</td>}
                <td className="td whitespace-nowrap text-right">
                  <Link to={`/assets/${a.id}`} className="btn-secondary mr-1 inline-block">ดูรายละเอียด</Link>
                  {canManage && a.status !== 'retired' && (
                    <button className="btn-secondary" onClick={() => setEditing(a)}>แก้ไข</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.data && <Pagination info={list.data.pagination} onPage={setPage} />}
      </div>

      {editing && (
        <AssetFormModal
          asset={editing === 'new' ? null : editing}
          categories={cats.data?.items ?? []}
          locations={locs.data?.items ?? []}
          departments={depts.data?.items ?? []}
          showPrice={showPrice}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            list.reload();
          }}
        />
      )}

      {scanning && <BarcodeScannerModal onClose={() => setScanning(false)} />}
      {printData && (
        <BarcodePrintModal companyName={printData.companyName} items={printData.items} onClose={() => setPrintData(null)} />
      )}
    </div>
  );
}

export function AssetFormModal({
  asset,
  categories,
  locations,
  departments,
  showPrice,
  onClose,
  onSaved,
}: {
  asset: AssetItem | null;
  categories: CategoryOption[];
  locations: LocationOption[];
  departments: DeptOption[];
  showPrice: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [f, setF] = useState({
    assetCode: asset?.assetCode ?? '',
    name: asset?.name ?? '',
    categoryId: asset?.categoryId ? String(asset.categoryId) : '',
    brand: asset?.brand ?? '',
    model: asset?.model ?? '',
    serialNumber: asset?.serialNumber ?? '',
    purchaseDate: asset?.purchaseDate ?? '',
    purchasePrice: asset?.purchasePrice != null ? String(asset.purchasePrice) : '',
    warrantyStartDate: asset?.warrantyStartDate ?? '',
    warrantyEndDate: asset?.warrantyEndDate ?? '',
    usefulLifeMonths: asset?.usefulLifeMonths != null ? String(asset.usefulLifeMonths) : '36',
    departmentId: asset?.departmentId ? String(asset.departmentId) : '',
    locationId: asset?.locationId ? String(asset.locationId) : '',
    description: asset?.description ?? '',
  });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const local: Record<string, string> = {};
    if (!f.name.trim()) local.name = 'กรุณากรอกชื่อทรัพย์สิน';
    if (!f.categoryId) local.categoryId = 'กรุณาเลือกประเภท';
    if (f.warrantyStartDate && f.warrantyEndDate && f.warrantyEndDate < f.warrantyStartDate) {
      local.warrantyEndDate = 'วันหมดประกันต้องไม่ก่อนวันเริ่มประกัน';
    }
    if (showPrice && f.purchasePrice !== '' && (Number.isNaN(Number(f.purchasePrice)) || Number(f.purchasePrice) < 0)) {
      local.purchasePrice = 'ราคาซื้อต้องเป็นตัวเลขไม่ติดลบ';
    }
    setErrs(local);
    setFormErr('');
    if (Object.keys(local).length) return;

    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        assetCode: f.assetCode.trim() ? f.assetCode.trim().toUpperCase() : null,
        name: f.name.trim(),
        categoryId: Number(f.categoryId),
        brand: f.brand.trim() || null,
        model: f.model.trim() || null,
        serialNumber: f.serialNumber.trim() || null,
        purchaseDate: f.purchaseDate || null,
        warrantyStartDate: f.warrantyStartDate || null,
        warrantyEndDate: f.warrantyEndDate || null,
        usefulLifeMonths: f.usefulLifeMonths ? Number(f.usefulLifeMonths) : null,
        departmentId: f.departmentId ? Number(f.departmentId) : null,
        locationId: f.locationId ? Number(f.locationId) : null,
        description: f.description.trim() || null,
      };
      if (showPrice) {
        body.purchasePrice = f.purchasePrice !== '' ? Number(f.purchasePrice) : null;
      }

      await api(asset ? `/assets/${asset.id}` : '/assets', {
        method: asset ? 'PUT' : 'POST',
        body,
      });
      toast('success', asset ? 'บันทึกการแก้ไขทรัพย์สินแล้ว' : 'เพิ่มทรัพย์สินและสร้าง Barcode แล้ว');
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.details) setErrs(Object.fromEntries(e.details.map((d) => [d.field, d.message])));
      setFormErr(e instanceof ApiError ? e.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={asset ? `แก้ไขทรัพย์สิน ${asset.assetCode}` : 'รับทรัพย์สิน IT เข้าระบบ'} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3">
        {formErr && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formErr}</div>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="รหัสทรัพย์สิน / Barcode (เว้นว่างเพื่อสร้างอัตโนมัติ)" error={errs.assetCode}>
            <input
              className="input font-mono uppercase"
              placeholder="เช่น NB-2026-0001"
              value={f.assetCode}
              onChange={set('assetCode')}
            />
          </Field>
          <Field label="ประเภททรัพย์สิน *" error={errs.categoryId}>
            <select className="input" value={f.categoryId} onChange={set('categoryId')}>
              <option value="">- เลือกประเภท -</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.code} - {c.name}</option>)}
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="ชื่อทรัพย์สิน *" error={errs.name}>
              <input className="input" placeholder="เช่น Notebook Lenovo ThinkPad L14" value={f.name} onChange={set('name')} />
            </Field>
          </div>
          <Field label="ยี่ห้อ (Brand)"><input className="input" value={f.brand} onChange={set('brand')} /></Field>
          <Field label="รุ่น (Model)"><input className="input" value={f.model} onChange={set('model')} /></Field>
          <Field label="Serial Number" error={errs.serialNumber}>
            <input className="input font-mono" value={f.serialNumber} onChange={set('serialNumber')} />
          </Field>
          <Field label="วันที่ซื้อ (Purchase Date)">
            <input type="date" className="input" value={f.purchaseDate} onChange={set('purchaseDate')} />
          </Field>
          {showPrice && (
            <Field label="ราคาซื้อ (บาท)" error={errs.purchasePrice}>
              <input type="number" step="0.01" min="0" className="input" value={f.purchasePrice} onChange={set('purchasePrice')} />
            </Field>
          )}
          <Field label="อายุการใช้งานที่กำหนด (เดือน) — แยกจากวันรับประกัน" error={errs.usefulLifeMonths}>
            <input type="number" min="1" max="600" className="input" placeholder="เช่น 36 (3 ปี) หรือ 60 (5 ปี)" value={f.usefulLifeMonths} onChange={set('usefulLifeMonths')} />
          </Field>
          <Field label="วันเริ่มรับประกัน (Warranty Start)">
            <input type="date" className="input" value={f.warrantyStartDate} onChange={set('warrantyStartDate')} />
          </Field>
          <Field label="วันหมดประกัน (Warranty End)" error={errs.warrantyEndDate}>
            <input type="date" className="input" value={f.warrantyEndDate} onChange={set('warrantyEndDate')} />
          </Field>
          <Field label="แผนกที่สังกัด">
            <select className="input" value={f.departmentId} onChange={set('departmentId')}>
              <option value="">- ไม่ระบุ -</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          <Field label="สถานที่ตั้ง (Location)">
            <select className="input" value={f.locationId} onChange={set('locationId')}>
              <option value="">- ไม่ระบุ -</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="รายละเอียดเพิ่มเติม">
              <textarea rows={2} className="input" value={f.description} onChange={set('description')} />
            </Field>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}</button>
        </div>
      </form>
    </Modal>
  );
}

