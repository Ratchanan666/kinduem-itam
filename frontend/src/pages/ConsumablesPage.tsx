import { FormEvent, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDebounced, useFetch } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { formatDateTime } from '../lib/format';
import { Badge, Field, Modal, PageInfo, Pagination, TableState } from '../components/ui';

export interface ConsumableItem {
  id: number;
  code: string;
  name: string;
  category: string | null;
  unit: string;
  quantityOnHand: number;
  reorderLevel: number;
  totalReceived: number;
  totalIssued: number;
  lastReceivedAt: string | null;
  isActive: boolean;
  isLowStock: boolean;
}

export default function ConsumablesPage() {
  const { can } = useAuth();
  const canManage = can('consumable.manage');
  const canSeeLedger = can('consumable.manage') || can('requisition.read_all');

  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [lowStock, setLowStock] = useState(false);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [page, setPage] = useState(1);

  const [modal, setModal] = useState<
    | { type: 'create' }
    | { type: 'edit' | 'receive' | 'adjust' | 'ledger'; item: ConsumableItem }
    | null
  >(null);

  const list = useFetch(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (q) p.set('search', q);
    if (lowStock) p.set('lowStock', 'true');
    if (includeInactive) p.set('includeInactive', 'true');
    return api<{ items: ConsumableItem[]; pagination: PageInfo }>(`/consumables?${p}`);
  }, [q, lowStock, includeInactive, page]);

  const rows = list.data?.items ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">คลังวัสดุสิ้นเปลือง IT (Consumable Inventory)</h2>
          <p className="text-xs text-slate-500">จัดเก็บและตัดยอดเป็นหน่วยย่อยที่ตรวจสอบได้ เช่น ชิ้น เส้น หัว</p>
        </div>
        {canManage && (
          <button className="btn-primary" onClick={() => setModal({ type: 'create' })}>+ เพิ่มรายการวัสดุ</button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          className="input max-w-xs"
          placeholder="ค้นหา รหัส / ชื่อวัสดุ / หมวดหมู่"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <label className="flex items-center gap-1.5 text-sm text-slate-700">
          <input type="checkbox" checked={lowStock} onChange={(e) => { setLowStock(e.target.checked); setPage(1); }} />
          เฉพาะวัสดุใกล้หมด / ต่ำกว่าจุดสั่งซื้อ
        </label>
        {canManage && (
          <label className="flex items-center gap-1.5 text-sm text-slate-700">
            <input type="checkbox" checked={includeInactive} onChange={(e) => { setIncludeInactive(e.target.checked); setPage(1); }} />
            รวมรายการที่ปิดใช้งาน
          </label>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">รหัส</th>
              <th className="th">ชื่อวัสดุ / ประเภท</th>
              <th className="th text-right">รับเข้าสะสม</th>
              <th className="th text-right">เบิกใช้สะสม</th>
              <th className="th text-right">คงเหลือ</th>
              <th className="th">หน่วยนับ</th>
              <th className="th">รับเข้าล่าสุด</th>
              <th className="th text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <TableState loading={list.loading} error={list.error} empty={rows.length === 0} cols={8} />
            {!list.loading && rows.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50">
                <td className="td font-mono">{c.code}</td>
                <td className="td">
                  <div className="font-medium text-slate-900">
                    {c.name} {!c.isActive && <Badge tone="slate">ปิดใช้งาน</Badge>}
                  </div>
                  <div className="text-xs text-slate-500">{c.category ?? 'ทั่วไป'} • จุดเตือนขั้นต่ำ {c.reorderLevel} {c.unit}</div>
                </td>
                <td className="td text-right font-mono text-slate-600">{c.totalReceived.toLocaleString()}</td>
                <td className="td text-right font-mono text-slate-600">{c.totalIssued.toLocaleString()}</td>
                <td className="td text-right font-mono font-semibold">
                  {c.quantityOnHand.toLocaleString()}{' '}
                  {c.quantityOnHand === 0 ? (
                    <Badge tone="red">หมด</Badge>
                  ) : c.isLowStock ? (
                    <Badge tone="amber">ใกล้หมด</Badge>
                  ) : null}
                </td>
                <td className="td">{c.unit}</td>
                <td className="td text-xs text-slate-500">{formatDateTime(c.lastReceivedAt)}</td>
                <td className="td whitespace-nowrap text-right">
                  {canManage && c.isActive && (
                    <>
                      <button className="btn-primary mr-1 py-1.5 text-xs" onClick={() => setModal({ type: 'receive', item: c })}>+ รับเข้า</button>
                      <button className="btn-secondary mr-1 text-xs" onClick={() => setModal({ type: 'adjust', item: c })}>ปรับยอด</button>
                    </>
                  )}
                  {canManage && (
                    <button className="btn-secondary mr-1 text-xs" onClick={() => setModal({ type: 'edit', item: c })}>แก้ไข</button>
                  )}
                  {canSeeLedger && (
                    <button className="btn-secondary text-xs" onClick={() => setModal({ type: 'ledger', item: c })}>ประวัติ</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.data && <Pagination info={list.data.pagination} onPage={setPage} />}
      </div>

      {modal?.type === 'create' && (
        <CreateConsumableModal onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />
      )}
      {modal?.type === 'edit' && (
        <EditConsumableModal item={modal.item} onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />
      )}
      {modal?.type === 'receive' && (
        <ReceiveStockModal item={modal.item} onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />
      )}
      {modal?.type === 'adjust' && (
        <AdjustStockModal item={modal.item} onClose={() => setModal(null)} onSaved={() => { setModal(null); list.reload(); }} />
      )}
      {modal?.type === 'ledger' && (
        <LedgerModal item={modal.item} onClose={() => setModal(null)} />
      )}
    </div>
  );
}

function CreateConsumableModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [category, setCategory] = useState('');
  const [unit, setUnit] = useState('ชิ้น');
  const [reorderLevel, setReorderLevel] = useState('10');
  const [mode, setMode] = useState<'unit' | 'pack'>('pack');
  const [packCount, setPackCount] = useState('1');
  const [packSize, setPackSize] = useState('100');
  const [initialQuantity, setInitialQuantity] = useState('0');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const computedTotal = mode === 'pack' ? (Number(packCount) || 0) * (Number(packSize) || 0) : Number(initialQuantity) || 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !unit.trim()) return setErr('กรุณากรอกชื่อวัสดุและหน่วยนับ');
    setBusy(true); setErr('');
    try {
      const body: Record<string, unknown> = {
        code: code.trim() || null,
        name: name.trim(),
        category: category.trim() || null,
        unit: unit.trim(),
        reorderLevel: Number(reorderLevel) || 0,
      };
      if (mode === 'pack' && computedTotal > 0) {
        body.packCount = Number(packCount);
        body.packSize = Number(packSize);
      } else {
        body.initialQuantity = Number(initialQuantity) || 0;
      }
      await api('/consumables', { method: 'POST', body });
      toast('success', 'เพิ่มรายการวัสดุสิ้นเปลืองแล้ว');
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'บันทึกไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title="เพิ่มรายการวัสดุสิ้นเปลือง" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="รหัสวัสดุ (เว้นว่างสร้างอัตโนมัติ)">
            <input className="input font-mono uppercase" placeholder="เช่น CON-0001" value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <Field label="ประเภทวัสดุ">
            <input className="input" placeholder="เช่น สายสัญญาณ, อุปกรณ์เครือข่าย" value={category} onChange={(e) => setCategory(e.target.value)} />
          </Field>
          <div className="col-span-2">
            <Field label="ชื่อวัสดุ *">
              <input className="input" placeholder="เช่น หัว RJ45 Cat6, สาย HDMI 2m" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          </div>
          <Field label="หน่วยนับย่อย * (เช่น ชิ้น, หัว, เส้น)">
            <input className="input" value={unit} onChange={(e) => setUnit(e.target.value)} />
          </Field>
          <Field label="จุดแจ้งเตือนขั้นต่ำ">
            <input type="number" min="0" className="input" value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} />
          </Field>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-medium">ยอดรับเข้าเริ่มต้น</span>
            <div className="flex gap-2 text-xs">
              <button type="button" onClick={() => setMode('pack')}
                className={`rounded px-2 py-1 ${mode === 'pack' ? 'bg-brand-600 text-white' : 'bg-white border border-slate-300'}`}>
                คำนวณจากกล่อง/แพ็ก
              </button>
              <button type="button" onClick={() => setMode('unit')}
                className={`rounded px-2 py-1 ${mode === 'unit' ? 'bg-brand-600 text-white' : 'bg-white border border-slate-300'}`}>
                ระบุหน่วยย่อยโดยตรง
              </button>
            </div>
          </div>
          {mode === 'pack' ? (
            <div className="grid grid-cols-2 gap-2">
              <Field label="จำนวนกล่อง / แพ็ก">
                <input type="number" min="0" className="input bg-white" value={packCount} onChange={(e) => setPackCount(e.target.value)} />
              </Field>
              <Field label={`จำนวน (${unit || 'หน่วย'}) ต่อกล่อง`}>
                <input type="number" min="1" className="input bg-white" value={packSize} onChange={(e) => setPackSize(e.target.value)} />
              </Field>
              <div className="col-span-2 text-xs text-brand-700">
                รวมรับเข้าเป็นหน่วยย่อย: <strong>{computedTotal.toLocaleString()} {unit}</strong>
              </div>
            </div>
          ) : (
            <Field label={`จำนวนรับเข้าเริ่มต้น (${unit})`}>
              <input type="number" min="0" className="input bg-white" value={initialQuantity} onChange={(e) => setInitialQuantity(e.target.value)} />
            </Field>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'บันทึก'}</button>
        </div>
      </form>
    </Modal>
  );
}

function EditConsumableModal({ item, onClose, onSaved }: { item: ConsumableItem; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(item.name);
  const [category, setCategory] = useState(item.category ?? '');
  const [unit, setUnit] = useState(item.unit);
  const [reorderLevel, setReorderLevel] = useState(String(item.reorderLevel));
  const [isActive, setIsActive] = useState(item.isActive);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !unit.trim()) return setErr('กรุณากรอกชื่อวัสดุและหน่วยนับ');
    setBusy(true); setErr('');
    try {
      await api(`/consumables/${item.id}`, {
        method: 'PUT',
        body: { name: name.trim(), category: category.trim() || null, unit: unit.trim(), reorderLevel: Number(reorderLevel) || 0, isActive },
      });
      toast('success', 'แก้ไขข้อมูลวัสดุแล้ว');
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title={`แก้ไขวัสดุ ${item.code}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        <Field label="ชื่อวัสดุ *"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="ประเภท"><input className="input" value={category} onChange={(e) => setCategory(e.target.value)} /></Field>
          <Field label="หน่วยนับย่อย *"><input className="input" value={unit} onChange={(e) => setUnit(e.target.value)} /></Field>
          <Field label="จุดแจ้งเตือนขั้นต่ำ">
            <input type="number" min="0" className="input" value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> เปิดให้เบิกใช้งาน
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'บันทึก'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ReceiveStockModal({ item, onClose, onSaved }: { item: ConsumableItem; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [mode, setMode] = useState<'pack' | 'unit'>('pack');
  const [packCount, setPackCount] = useState('1');
  const [packSize, setPackSize] = useState('100');
  const [quantity, setQuantity] = useState('10');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const totalUnits = mode === 'pack' ? (Number(packCount) || 0) * (Number(packSize) || 0) : Number(quantity) || 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (totalUnits < 1) return setErr('จำนวนรับเข้าต้องมากกว่า 0');
    setBusy(true); setErr('');
    try {
      const body = mode === 'pack'
        ? { packCount: Number(packCount), packSize: Number(packSize), note: note.trim() || null }
        : { quantity: Number(quantity), note: note.trim() || null };
      await api(`/consumables/${item.id}/receive`, { method: 'POST', body });
      toast('success', `รับเข้า ${totalUnits.toLocaleString()} ${item.unit} สำเร็จ`);
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title={`รับวัสดุเข้าสต็อก: ${item.name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        <div className="flex gap-2">
          <button type="button" onClick={() => setMode('pack')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${mode === 'pack' ? 'bg-brand-600 text-white' : 'border border-slate-300 bg-white'}`}>
            รับเป็นกล่อง / แพ็ก
          </button>
          <button type="button" onClick={() => setMode('unit')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${mode === 'unit' ? 'bg-brand-600 text-white' : 'border border-slate-300 bg-white'}`}>
            ระบุจำนวน ({item.unit}) โดยตรง
          </button>
        </div>

        {mode === 'pack' ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="จำนวนกล่อง / แพ็ก *">
              <input type="number" min="1" className="input" value={packCount} onChange={(e) => setPackCount(e.target.value)} />
            </Field>
            <Field label={`บรรจุต่อกล่อง (${item.unit}) *`}>
              <input type="number" min="1" className="input" value={packSize} onChange={(e) => setPackSize(e.target.value)} />
            </Field>
          </div>
        ) : (
          <Field label={`จำนวนรับเข้า (${item.unit}) *`}>
            <input type="number" min="1" className="input" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </Field>
        )}

        <div className="rounded-lg bg-brand-50 p-3 text-xs text-brand-900">
          คงเหลือเดิม <strong>{item.quantityOnHand.toLocaleString()} {item.unit}</strong> + รับเข้า <strong>{totalUnits.toLocaleString()} {item.unit}</strong>{' '}
          = ยอดหลังรับเข้า <strong>{(item.quantityOnHand + totalUnits).toLocaleString()} {item.unit}</strong>
        </div>

        <Field label="หมายเหตุ / เลขใบส่งของ">
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น รับจากผู้ขาย Lot ธ.ค." />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'ยืนยันรับเข้า'}</button>
        </div>
      </form>
    </Modal>
  );
}

function AdjustStockModal({ item, onClose, onSaved }: { item: ConsumableItem; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [delta, setDelta] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = Number(delta);
    if (!Number.isInteger(n) || n === 0) return setErr('กรุณาระบุจำนวนเต็มบวกหรือลบ (ไม่ใช่ 0)');
    if (!note.trim()) return setErr('กรุณาระบุเหตุผลการปรับยอด');
    setBusy(true); setErr('');
    try {
      await api(`/consumables/${item.id}/adjust`, { method: 'POST', body: { delta: n, note: note.trim() } });
      toast('success', 'ปรับยอดคงเหลือแล้ว');
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title={`ปรับยอดตรวจนับ: ${item.name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        <p className="text-xs text-slate-500">คงเหลือปัจจุบัน: <strong>{item.quantityOnHand} {item.unit}</strong> (ใส่ค่าลบ เช่น -5 เพื่อตัดยอดชำรุด/ตรวจนับขาด)</p>
        <Field label={`จำนวนที่ปรับ (+ เพิ่ม / - ลด) หน่วย ${item.unit} *`}>
          <input type="number" className="input" placeholder="เช่น -2 หรือ 5" value={delta} onChange={(e) => setDelta(e.target.value)} />
        </Field>
        <Field label="เหตุผลการปรับยอด *">
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น ตรวจนับสต็อกประจำเดือน" />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'บันทึกการปรับยอด'}</button>
        </div>
      </form>
    </Modal>
  );
}

interface TxRow {
  id: number;
  type: 'IN' | 'OUT' | 'ADJUST';
  quantity: number;
  balanceAfter: number;
  packCount: number | null;
  packSize: number | null;
  note: string | null;
  createdBy: string | null;
  requisitionNo: string | null;
  requesterName: string | null;
  createdAt: string;
}

function LedgerModal({ item, onClose }: { item: ConsumableItem; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const txs = useFetch(
    () => api<{ items: TxRow[]; pagination: PageInfo }>(`/consumables/${item.id}/transactions?page=${page}&pageSize=15`),
    [item.id, page]
  );

  return (
    <Modal title={`ประวัติรับเข้า–เบิกจ่าย: ${item.name} (${item.unit})`} onClose={onClose} wide>
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">วัน-เวลา</th>
              <th className="th">ประเภท</th>
              <th className="th text-right">จำนวน</th>
              <th className="th text-right">คงเหลือหลังรายการ</th>
              <th className="th">อ้างอิง / หมายเหตุ</th>
              <th className="th">ผู้บันทึก</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <TableState loading={txs.loading} error={txs.error} empty={(txs.data?.items.length ?? 0) === 0} cols={6} />
            {txs.data?.items.map((t) => (
              <tr key={t.id}>
                <td className="td text-xs">{formatDateTime(t.createdAt)}</td>
                <td className="td">
                  <Badge tone={t.type === 'IN' ? 'green' : t.type === 'OUT' ? 'blue' : 'amber'}>
                    {t.type === 'IN' ? 'รับเข้า' : t.type === 'OUT' ? 'เบิกจ่าย' : 'ปรับยอด'}
                  </Badge>
                </td>
                <td className={`td text-right font-mono font-medium ${t.quantity > 0 ? 'text-green-700' : 'text-red-700'}`}>
                  {t.quantity > 0 ? `+${t.quantity}` : t.quantity}
                </td>
                <td className="td text-right font-mono">{t.balanceAfter}</td>
                <td className="td text-xs">
                  {t.requisitionNo && <span className="font-mono font-medium text-brand-700">{t.requisitionNo} ({t.requesterName}) </span>}
                  {t.packCount ? `(${t.packCount} แพ็ก × ${t.packSize}) ` : ''}
                  {t.note ?? ''}
                </td>
                <td className="td text-xs">{t.createdBy ?? '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {txs.data && <Pagination info={txs.data.pagination} onPage={setPage} />}
      </div>
    </Modal>
  );
}

