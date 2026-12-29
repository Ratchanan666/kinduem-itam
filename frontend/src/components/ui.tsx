import { ReactNode, useEffect } from 'react';

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}
        className={`my-8 w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} rounded-xl bg-white shadow-xl`}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h3 className="font-semibold">{title}</h3>
          <button onClick={onClose} aria-label="ปิด" className="text-slate-400 hover:text-slate-700">✕</button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, message, confirmText = 'ยืนยัน', busy, onConfirm, onCancel }: {
  title: string; message: string; confirmText?: string; busy?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="mb-5 text-sm text-slate-600">{message}</p>
      <div className="flex justify-end gap-2">
        <button onClick={onCancel} className="btn-secondary">ยกเลิก</button>
        <button onClick={onConfirm} disabled={busy} className="btn-primary">{busy ? 'กำลังดำเนินการ...' : confirmText}</button>
      </div>
    </Modal>
  );
}

export interface PageInfo { page: number; pageSize: number; total: number; totalPages: number }

export function Pagination({ info, onPage }: { info: PageInfo; onPage: (p: number) => void }) {
  return (
    <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
      <span>ทั้งหมด {info.total} รายการ</span>
      <div className="flex items-center gap-2">
        <button className="btn-secondary" disabled={info.page <= 1} onClick={() => onPage(info.page - 1)}>ก่อนหน้า</button>
        <span>{info.page} / {info.totalPages}</span>
        <button className="btn-secondary" disabled={info.page >= info.totalPages} onClick={() => onPage(info.page + 1)}>ถัดไป</button>
      </div>
    </div>
  );
}

export function TableState({ loading, error, empty, cols }: { loading: boolean; error: string; empty: boolean; cols: number }) {
  if (!loading && !error && !empty) return null;
  return (
    <tr><td colSpan={cols} className="px-4 py-10 text-center text-sm">
      {loading ? <span className="text-slate-500">กำลังโหลดข้อมูล...</span> : error ? <span className="text-red-600">{error}</span> : <span className="text-slate-500">ไม่พบข้อมูล</span>}
    </td></tr>
  );
}

export function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <div className="mt-1">{children}</div>
      {error && <span className="mt-1 block text-xs font-normal text-red-600">{error}</span>}
    </label>
  );
}

export function Badge({ tone, children }: { tone: 'green' | 'red' | 'amber' | 'slate' | 'blue'; children: ReactNode }) {
  const c = {
    green: 'bg-green-100 text-green-800',
    red: 'bg-red-100 text-red-800',
    amber: 'bg-amber-100 text-amber-800',
    slate: 'bg-slate-100 text-slate-700',
    blue: 'bg-blue-100 text-blue-800',
  }[tone];
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${c}`}>{children}</span>;
}

