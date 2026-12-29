import { useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useFetch } from '../lib/hooks';
import { useToast } from '../lib/toast';
import {
  ASSET_STATUS_LABEL,
  BORROW_STATUS_LABEL,
  REPAIR_STATUS_LABEL,
  REPAIR_TYPE_LABEL,
  REQUISITION_STATUS_LABEL,
  todayLocal,
} from '../lib/format';
import { TableState } from '../components/ui';
import { CategoryOption } from './AssetsPage';

type ReportTab = 'assets' | 'borrows' | 'requisitions' | 'repairs' | 'depreciation' | 'expenses' | 'demand';

interface ReportPreview {
  title: string;
  companyName: string;
  filterText: string;
  columns: { key: string; header: string; align?: 'left' | 'right' }[];
  rows: Record<string, string | number>[];
  summary: { label: string; value: string }[];
}

export default function ReportsPage() {
  const { can } = useAuth();
  const toast = useToast();

  const availableTabs: { key: ReportTab; label: string; show: boolean }[] = [
    { key: 'assets', label: 'รายงานทรัพย์สิน', show: can('asset.read') },
    { key: 'borrows', label: 'รายงานการยืม–คืน', show: can('borrow.read_all') },
    { key: 'requisitions', label: 'รายงานการเบิกวัสดุ', show: can('requisition.read_all') },
    { key: 'repairs', label: 'รายงานการซ่อม', show: can('repair.read_all') },
    { key: 'demand', label: 'ความต้องการอุปกรณ์', show: ['asset.read', 'borrow.read_all', 'requisition.read_all', 'consumable.read'].every(can) },
    { key: 'depreciation', label: 'ค่าเสื่อมราคา', show: can('report.finance') },
    { key: 'expenses', label: 'ประวัติค่าใช้จ่าย IT', show: can('report.finance') },
  ];
  const tabs = availableTabs.filter((t) => t.show);

  const [type, setType] = useState<ReportTab>(tabs[0]?.key ?? 'assets');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState('');
  const [repairType, setRepairType] = useState('');
  const [exportBusy, setExportBusy] = useState<'xlsx' | 'pdf' | null>(null);

  const isDepreciation = type === 'depreciation';
  const isFinance = isDepreciation || type === 'expenses';
  const hasStatusFilter = !isFinance && type !== 'demand';
  const hasCategoryFilter = type === 'assets' || isFinance;

  const cats = useFetch(() => (can('asset.read') ? api<{ items: CategoryOption[] }>('/assets/categories') : Promise.resolve({ items: [] })), []);

  function buildQueryString(format: 'json' | 'xlsx' | 'pdf') {
    const p = new URLSearchParams({ format });
    if (dateFrom && !isDepreciation) p.set('dateFrom', dateFrom);
    if (dateTo) p.set('dateTo', dateTo);
    if (hasCategoryFilter && categoryId) p.set('categoryId', categoryId);
    if (status) p.set('status', status);
    if (type === 'repairs' && repairType) p.set('repairType', repairType);
    return p.toString();
  }

  const preview = useFetch(
    () => api<ReportPreview>(`/reports/${type}?${buildQueryString('json')}`),
    [type, dateFrom, dateTo, categoryId, status, repairType]
  );

  async function download(format: 'xlsx' | 'pdf') {
    setExportBusy(format);
    try {
      const blob = await api<Blob>(`/reports/${type}?${buildQueryString(format)}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = todayLocal();
      a.href = url;
      a.download = `kinduem_${type}_${stamp}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      toast('success', `ส่งออกไฟล์ ${format.toUpperCase()} เรียบร้อยแล้ว`);
    } catch (e) {
      toast('error', e instanceof ApiError ? e.message : 'ส่งออกรายงานไม่สำเร็จ');
    } finally {
      setExportBusy(null);
    }
  }

  const statusOptions =
    type === 'assets'
      ? ASSET_STATUS_LABEL
      : type === 'borrows'
        ? BORROW_STATUS_LABEL
        : type === 'requisitions'
          ? REQUISITION_STATUS_LABEL
          : REPAIR_STATUS_LABEL;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">รายงานสรุปผล (Reports & Export)</h2>
          <p className="text-xs text-slate-500">ค้นหาตามช่วงเวลา กรองตามประเภทและสถานะ พร้อมส่งออกเป็น Excel และ PDF</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-secondary" disabled={!!exportBusy} onClick={() => download('xlsx')}>
            {exportBusy === 'xlsx' ? 'กำลังสร้าง Excel...' : 'ส่งออก Excel (.xlsx)'}
          </button>
          <button className="btn-primary" disabled={!!exportBusy} onClick={() => download('pdf')}>
            {exportBusy === 'pdf' ? 'กำลังสร้าง PDF...' : 'ส่งออก PDF (.pdf)'}
          </button>
        </div>
      </div>

      {/* Report Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => { setType(t.key); setStatus(''); setCategoryId(''); setRepairType(''); }}
            className={`border-b-2 px-4 py-2 text-sm font-medium ${
              type === t.key ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        {!isDepreciation && (
          <label className="text-xs font-medium text-slate-600">
            ตั้งแต่วันที่
            <input type="date" className="input mt-1" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </label>
        )}
        <label className="text-xs font-medium text-slate-600">
          {isDepreciation ? 'คำนวณ ณ วันที่ (ว่าง = วันนี้)' : 'ถึงวันที่'}
          <input type="date" className="input mt-1" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        </label>
        {hasCategoryFilter && (
          <label className="text-xs font-medium text-slate-600">
            ประเภททรัพย์สิน
            <select className="input mt-1 min-w-[11rem]" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">ทุกประเภท</option>
              {cats.data?.items.map((c) => <option key={c.id} value={c.id}>{c.code} - {c.name}</option>)}
            </select>
          </label>
        )}
        {hasStatusFilter && (
          <label className="text-xs font-medium text-slate-600">
            สถานะ
            <select className="input mt-1 min-w-[11rem]" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">ทุกสถานะ</option>
              {Object.entries(statusOptions).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        )}
        {type === 'repairs' && (
          <label className="text-xs font-medium text-slate-600">
            ประเภทการซ่อม
            <select className="input mt-1 min-w-[12rem]" value={repairType} onChange={(e) => setRepairType(e.target.value)}>
              <option value="">ทั้งหมด</option>
              {Object.entries(REPAIR_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        )}
        {((dateFrom && !isDepreciation) || dateTo || categoryId || status || repairType) && (
          <button
            type="button"
            className="btn-secondary text-xs"
            onClick={() => { setDateFrom(''); setDateTo(''); setCategoryId(''); setStatus(''); setRepairType(''); }}
          >
            ล้างตัวกรอง
          </button>
        )}
      </div>

      {/* Summary Strip */}
      {preview.data && (
        <div className="flex flex-wrap gap-3">
          {preview.data.summary.map((s, idx) => (
            <div key={idx} className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
              <div className="text-xs text-slate-500">{s.label}</div>
              <div className="font-mono text-base font-bold text-slate-900">{s.value}</div>
            </div>
          ))}
        </div>
      )}

      {/* Preview Data Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              {preview.data?.columns.map((c) => (
                <th key={c.key} className={`th ${c.align === 'right' ? 'text-right' : ''}`}>{c.header}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <TableState
              loading={preview.loading}
              error={preview.error}
              empty={(preview.data?.rows.length ?? 0) === 0}
              cols={preview.data?.columns.length ?? 6}
            />
            {!preview.loading && preview.data?.rows.slice(0, 200).map((r, idx) => (
              <tr key={idx} className="hover:bg-slate-50">
                {preview.data!.columns.map((c) => (
                  <td key={c.key} className={`td text-xs ${c.align === 'right' ? 'text-right font-mono' : ''}`}>
                    {r[c.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {preview.data && preview.data.rows.length > 200 && (
          <div className="border-t border-slate-200 px-4 py-2 text-xs text-slate-500">
            แสดงตัวอย่าง 200 รายการแรกจากทั้งหมด {preview.data.rows.length} รายการ (ส่งออก Excel หรือ PDF เพื่อดูข้อมูลครบทุกรายการ)
          </div>
        )}
      </div>
    </div>
  );
}

