import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';

const MENU: { to: string; label: string; end?: boolean; anyPerm?: string[] }[] = [
  { to: '/', label: 'แดชบอร์ด (Dashboard)', end: true, anyPerm: ['dashboard.view'] },
  { to: '/assets', label: 'ทรัพย์สิน IT (Assets)', anyPerm: ['asset.read', 'asset.read_own'] },
  { to: '/borrows', label: 'ยืม–คืนอุปกรณ์ (Borrowing)', anyPerm: ['borrow.read_all', 'borrow.read_own'] },
  { to: '/requisitions', label: 'เบิกวัสดุ (Requisitions)', anyPerm: ['requisition.read_all', 'requisition.read_own'] },
  { to: '/consumables', label: 'คลังวัสดุสิ้นเปลือง (Inventory)', anyPerm: ['consumable.read'] },
  { to: '/repairs', label: 'แจ้งซ่อมบำรุง (Repairs)', anyPerm: ['repair.read_all', 'repair.read_own'] },
  { to: '/employees', label: 'พนักงาน (Personnel)', anyPerm: ['employee.read'] },
  { to: '/reports', label: 'รายงาน (Reports)', anyPerm: ['report.view'] },
  { to: '/users', label: 'ผู้ใช้งาน (Users)', anyPerm: ['user.manage'] },
  { to: '/settings', label: 'ตั้งค่าระบบ (Settings)', anyPerm: ['setting.manage'] },
  { to: '/profile', label: 'ข้อมูลส่วนตัว', end: true },
  { to: '/change-password', label: 'เปลี่ยนรหัสผ่าน', end: true },
];

export default function Layout() {
  const { user, logout, can } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);

  async function doLogout() {
    await logout();
    nav('/login', { replace: true });
  }

  const items = MENU.filter((m) => !m.anyPerm || m.anyPerm.some((p) => can(p)));
  const link = ({ isActive }: { isActive: boolean }) =>
    `block rounded-lg px-3 py-2 text-sm transition ${isActive ? 'bg-brand-600 font-medium text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}`;

  return (
    <div className="flex min-h-screen">
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-64 transform flex-col bg-slate-900 p-4 transition-transform md:static md:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="mb-6 border-b border-slate-800 px-2 pb-4 text-white">
          <div className="text-base font-bold tracking-wide">KINDUEM CO., LTD.</div>
          <div className="text-xs text-slate-400">ระบบบริหารทรัพย์สิน IT (HQ)</div>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto" onClick={() => setOpen(false)}>
          {items.map((m) => (
            <NavLink key={m.to} to={m.to} end={m.end} className={link}>{m.label}</NavLink>
          ))}
        </nav>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setOpen(false)} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 shadow-2xs">
          <button className="rounded-lg border border-slate-300 px-3 py-1 text-sm md:hidden" onClick={() => setOpen(true)} aria-label="เปิดเมนู">เมนู</button>
          <div className="hidden text-xs text-slate-500 md:block">บริษัท กินดื่ม จำกัด • สำนักงานใหญ่</div>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="text-right">
              <span className="block font-medium text-slate-800">
                {user?.employee ? `${user.employee.firstName} ${user.employee.lastName}` : user?.username}
              </span>
              <span className="block text-xs text-slate-500">{user?.roleName} ({user?.username})</span>
            </span>
            <button onClick={doLogout} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-100">
              ออกจากระบบ
            </button>
          </div>
        </header>
        <main className="flex-1 p-4 md:p-6"><Outlet /></main>
      </div>
    </div>
  );
}
