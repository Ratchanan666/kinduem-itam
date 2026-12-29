import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useFetch } from '../lib/hooks';
import {
  ASSET_STATUS_LABEL,
  ASSET_STATUS_TONE,
  REPAIR_STATUS_LABEL,
  formatDate,
  formatDateTime,
  formatMoney,
} from '../lib/format';
import { Badge } from '../components/ui';

export default function DashboardPage() {
  const { user, can } = useAuth();
  const dash = useFetch(() => api<any>('/dashboard'), []);

  if (dash.loading) return <div className="py-12 text-center text-slate-500">กำลังโหลดข้อมูลภาพรวม...</div>;
  if (dash.error || !dash.data) {
    return <div className="rounded-xl border border-red-200 bg-white p-6 text-center text-red-600">{dash.error || 'ไม่สามารถโหลดข้อมูลได้'}</div>;
  }

  const d = dash.data;

  // Employee Dashboard
  if (d.mode === 'employee') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">แดชบอร์ดพนักงาน (My IT Workspace)</h2>
            <p className="text-xs text-slate-500">
              สวัสดี {user?.employee ? `${user.employee.firstName} ${user.employee.lastName} (${user.employee.code})` : user?.username}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {can('borrow.request') && <Link to="/borrows" className="btn-primary text-xs">ขอยืมอุปกรณ์</Link>}
            {can('requisition.request') && <Link to="/requisitions" className="btn-secondary text-xs">ขอเบิกวัสดุ</Link>}
            {can('repair.report') && <Link to="/repairs" className="btn-secondary text-xs">แจ้งซ่อม</Link>}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <StatCard label="ทรัพย์สินที่ครอบครอง" value={d.counts.myAssets} tone="blue" to="/assets" />
          <StatCard label="กำลังยืมอุปกรณ์" value={d.counts.activeBorrows} tone="amber" to="/borrows" />
          <StatCard label="คำขอยืมรออนุมัติ" value={d.counts.pendingBorrows} tone="slate" to="/borrows" />
          <StatCard label="คำขอเบิกรออนุมัติ" value={d.counts.pendingRequisitions} tone="slate" to="/requisitions" />
          <StatCard label="แจ้งซ่อมกำลังดำเนินการ" value={d.counts.openRepairs} tone="red" to="/repairs" />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold text-slate-800">ทรัพย์สินในความรับผิดชอบ</h3>
              <Link to="/assets" className="text-xs text-brand-600 hover:underline">ดูทั้งหมด →</Link>
            </div>
            {d.myAssets.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-400">ไม่มีทรัพย์สินในความครอบครอง</p>
            ) : (
              <div className="divide-y divide-slate-100 text-sm">
                {d.myAssets.map((a: any) => (
                  <div key={a.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <Link to={`/assets/${a.id}`} className="font-mono text-xs font-semibold text-brand-700 hover:underline">{a.assetCode}</Link>
                      <div className="font-medium text-slate-800">{a.name}</div>
                      <div className="text-xs text-slate-500">{a.categoryName} • {a.locationName ?? '-'}</div>
                    </div>
                    <Badge tone={ASSET_STATUS_TONE[a.status] ?? 'slate'}>{ASSET_STATUS_LABEL[a.status]}</Badge>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold text-slate-800">ประวัติการแจ้งซ่อมล่าสุด</h3>
              <Link to="/repairs" className="text-xs text-brand-600 hover:underline">ดูทั้งหมด →</Link>
            </div>
            {d.myRepairs.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-400">ไม่มีรายการแจ้งซ่อม</p>
            ) : (
              <div className="divide-y divide-slate-100 text-sm">
                {d.myRepairs.map((r: any) => (
                  <div key={r.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <div className="font-mono text-xs text-slate-600">{r.repairNo} • {r.assetCode}</div>
                      <div className="text-xs text-slate-800">{r.symptom}</div>
                      <div className="text-xs text-slate-400">{formatDateTime(r.reportedAt)}</div>
                    </div>
                    <Badge tone={r.status === 'completed' ? 'green' : r.status === 'unrepairable' ? 'red' : 'amber'}>
                      {REPAIR_STATUS_LABEL[r.status] ?? r.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Enterprise Dashboard (Admin, IT Support, Finance, Purchasing)
  const s = d.summary;
  const maxCat = Math.max(1, ...d.byCategory.map((c: any) => c.count));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">ภาพรวมระบบบริหารทรัพย์สิน IT (Enterprise Dashboard)</h2>
          <p className="text-xs text-slate-500">{d.thresholds.companyName} • สำนักงานใหญ่ • มุมมองสำหรับ {user?.roleName}</p>
        </div>
        <div className="flex gap-2">
          {can('report.view') && <Link to="/reports" className="btn-secondary text-xs">ออกรายงาน Excel / PDF</Link>}
          {can('asset.manage') && <Link to="/assets" className="btn-primary text-xs">จัดการทรัพย์สิน</Link>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <StatCard label="ทรัพย์สินทั้งหมด" value={s.totalAssets} tone="blue" to="/assets" />
        <StatCard label="พร้อมใช้งาน" value={s.available} tone="green" to="/assets?status=available" />
        <StatCard label="กำลังใช้งาน / ถูกยืม" value={s.inUse} sub={`ประจำ ${s.inUsePermanent} • ยืม ${s.borrowed}`} tone="blue" to="/assets" />
        <StatCard label="กำลังซ่อม / ชำรุด" value={s.repairing} tone="red" to="/assets?status=repairing" />
        <StatCard label="ปลดระวางแล้ว" value={s.retired} tone="slate" to="/assets?status=retired" />
        {(can('borrow.read_all') || can('requisition.read_all')) ? (
          <StatCard label="คำขอรออนุมัติ" value={s.pendingApprovals} sub={`ยืม ${s.pendingBorrows} • เบิก ${s.pendingRequisitions}`} tone="amber" to="/borrows" />
        ) : (
          <StatCard label="ใบแจ้งซ่อมเปิดอยู่" value={s.openRepairs} tone="amber" to="/repairs" />
        )}
      </div>

      {d.finance && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {d.finance.totalPurchaseValue !== undefined && (
            <div className="rounded-xl border border-brand-100 bg-white p-4 shadow-sm">
              <div className="text-xs text-slate-500">มูลค่าซื้อทรัพย์สินทั้งหมด (รวมปลดระวาง)</div>
              <div className="mt-1 font-mono text-xl font-bold text-brand-900">{formatMoney(d.finance.totalPurchaseValue)}</div>
            </div>
          )}
          {d.finance.activePurchaseValue !== undefined && (
            <div className="rounded-xl border border-brand-100 bg-white p-4 shadow-sm">
              <div className="text-xs text-slate-500">มูลค่าทรัพย์สินที่ยังใช้งานอยู่</div>
              <div className="mt-1 font-mono text-xl font-bold text-green-700">{formatMoney(d.finance.activePurchaseValue)}</div>
            </div>
          )}
          {d.finance.totalRepairCost !== undefined && (
            <div className="rounded-xl border border-brand-100 bg-white p-4 shadow-sm">
              <div className="text-xs text-slate-500">ค่าใช้จ่ายในการซ่อมบำรุงสะสม</div>
              <div className="mt-1 font-mono text-xl font-bold text-amber-700">{formatMoney(d.finance.totalRepairCost)}</div>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
          <h3 className="mb-3 font-semibold text-slate-800">จำนวนทรัพย์สินแยกตามประเภท (By Category)</h3>
          <div className="space-y-2.5 text-sm">
            {d.byCategory.map((c: any) => (
              <div key={c.id}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">{c.code} – {c.name}</span>
                  <span className="font-mono text-slate-600">
                    {c.count} รายการ{c.totalValue !== undefined ? ` (${formatMoney(c.totalValue)})` : ''}
                  </span>
                </div>
                <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.max(c.count > 0 ? 4 : 0, (c.count / maxCat) * 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="mb-3 font-semibold text-slate-800">จำนวนทรัพย์สินตามสถานะ</h3>
          <div className="divide-y divide-slate-100 text-sm">
            {Object.entries(ASSET_STATUS_LABEL).map(([key, label]) => {
              const found = d.byStatus.find((x: any) => x.status === key);
              const cnt = found ? found.count : 0;
              return (
                <div key={key} className="flex items-center justify-between py-2">
                  <Badge tone={ASSET_STATUS_TONE[key] ?? 'slate'}>{label}</Badge>
                  <span className="font-mono font-semibold">{cnt}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-slate-800">อุปกรณ์ใกล้ครบอายุการใช้งาน / ชำรุดซ่อมไม่ได้</h3>
              <p className="text-xs text-slate-500">แจ้งเตือนล่วงหน้า {d.thresholds.eolDays} วัน เพื่อให้ IT ตรวจสภาพและวางแผนจัดซื้อทดแทน</p>
            </div>
            <Link to="/assets?lifecycle=near_eol" className="text-xs text-brand-600 hover:underline">ดูทั้งหมด →</Link>
          </div>
          {d.nearEol.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">ไม่มีอุปกรณ์ที่ใกล้ครบอายุการใช้งาน</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {d.nearEol.map((a: any) => (
                <div key={a.id} className="flex items-center justify-between py-2">
                  <div>
                    <Link to={`/assets/${a.id}`} className="font-mono font-semibold text-brand-700 hover:underline">{a.assetCode}</Link>
                    <span className="ml-2 font-medium text-slate-800">{a.name}</span>
                    <div className="text-slate-500">{a.categoryName} • ครบกำหนด: {formatDate(a.endOfLifeDate)}</div>
                  </div>
                  {a.isUnrepairable ? <Badge tone="red">ซ่อมไม่ได้</Badge> : <Badge tone="amber">ตรวจสอบอายุ</Badge>}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-slate-800">อุปกรณ์ใกล้หมดประกัน</h3>
              <p className="text-xs text-slate-500">ภายใน {d.thresholds.warrantyDays} วันข้างหน้า (แยกจากอายุการใช้งาน)</p>
            </div>
            <Link to="/assets?lifecycle=near_warranty" className="text-xs text-brand-600 hover:underline">ดูทั้งหมด →</Link>
          </div>
          {d.nearWarranty.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">ไม่มีอุปกรณ์ใกล้หมดประกันในช่วงนี้</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {d.nearWarranty.map((a: any) => (
                <div key={a.id} className="flex items-center justify-between py-2">
                  <div>
                    <Link to={`/assets/${a.id}`} className="font-mono font-semibold text-brand-700 hover:underline">{a.assetCode}</Link>
                    <span className="ml-2 font-medium text-slate-800">{a.name}</span>
                    <div className="text-slate-500">{a.categoryName}</div>
                  </div>
                  <Badge tone="amber">หมดประกัน {formatDate(a.warrantyEndDate)}</Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {can('repair.read_all') && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold text-slate-800">รายการแจ้งซ่อมล่าสุด (เปิดงาน {s.openRepairs})</h3>
              <Link to="/repairs" className="text-xs text-brand-600 hover:underline">จัดการงานซ่อม →</Link>
            </div>
            {d.recentRepairs.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-400">ยังไม่มีรายการแจ้งซ่อม</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {d.recentRepairs.map((r: any) => (
                  <div key={r.id} className="flex items-center justify-between py-2">
                    <div>
                      <span className="font-mono font-semibold text-slate-700">{r.repairNo}</span>
                      <span className="ml-2 text-slate-800">{r.assetCode} – {r.assetName}</span>
                      <div className="text-slate-500">ผู้แจ้ง: {r.reportedByName} • {r.symptom}</div>
                    </div>
                    <div className="text-right">
                      <Badge tone={r.status === 'completed' ? 'green' : r.status === 'unrepairable' ? 'red' : 'amber'}>
                        {REPAIR_STATUS_LABEL[r.status] ?? r.status}
                      </Badge>
                      {r.cost != null && <div className="mt-0.5 font-mono text-slate-600">{formatMoney(r.cost)}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {d.consumables && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-slate-800">วัสดุสิ้นเปลืองคงเหลือ</h3>
                <p className="text-xs text-slate-500">
                  ทั้งหมด {d.consumables.itemCount} รายการ ({d.consumables.totalUnits.toLocaleString()} หน่วยย่อย)
                </p>
              </div>
              <Link to="/consumables" className="text-xs text-brand-600 hover:underline">เปิดคลังวัสดุ →</Link>
            </div>
            {d.consumables.lowStockItems.length === 0 ? (
              <p className="py-6 text-center text-sm text-green-700">วัสดุสิ้นเปลืองทุกรายการมีจำนวนเพียงพอ</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {d.consumables.lowStockItems.map((c: any) => (
                  <div key={c.id} className="flex items-center justify-between py-2">
                    <div>
                      <span className="font-mono font-semibold">{c.code}</span> – <span className="font-medium">{c.name}</span>
                      <div className="text-slate-500">จุดเตือนขั้นต่ำ: {c.reorderLevel} {c.unit}</div>
                    </div>
                    <Badge tone={c.quantityOnHand === 0 ? 'red' : 'amber'}>
                      คงเหลือ {c.quantityOnHand} {c.unit}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({ label, value, sub, tone, to }: {
  label: string; value: number | string; sub?: string; tone: 'blue' | 'green' | 'amber' | 'red' | 'slate'; to: string;
}) {
  const border = {
    blue: 'border-l-brand-600',
    green: 'border-l-green-600',
    amber: 'border-l-amber-500',
    red: 'border-l-red-600',
    slate: 'border-l-slate-400',
  }[tone];
  return (
    <Link to={to} className={`rounded-xl border border-slate-200 border-l-4 ${border} bg-white p-4 shadow-sm transition hover:shadow-md`}>
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-bold text-slate-900">{typeof value === 'number' ? value.toLocaleString() : value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </Link>
  );
}
