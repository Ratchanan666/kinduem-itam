import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';

export default function ChangePasswordPage() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const local: string[] = [];
    if (next.length < 8) local.push('รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร');
    if (!/[A-Za-z]/.test(next) || !/\d/.test(next)) local.push('ต้องมีทั้งตัวอักษรและตัวเลข');
    if (next !== confirm) local.push('ยืนยันรหัสผ่านไม่ตรงกัน');
    if (local.length) return setErrors(local);
    setErrors([]);
    setBusy(true);
    try {
      await api('/auth/change-password', { method: 'POST', body: { currentPassword: current, newPassword: next } });
      toast('success', 'เปลี่ยนรหัสผ่านสำเร็จ กรุณาเข้าสู่ระบบใหม่');
      await logout();
      nav('/login', { replace: true });
    } catch (err) {
      setErrors(err instanceof ApiError ? [err.message, ...(err.details?.map((d) => d.message) ?? [])] : ['เกิดข้อผิดพลาด']);
    } finally {
      setBusy(false);
    }
  }

  const input = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100';
  return (
    <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="mb-1 text-lg font-semibold">เปลี่ยนรหัสผ่าน</h2>
      {user?.mustChangePassword && <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">กรุณาเปลี่ยนรหัสผ่านก่อนเริ่มใช้งานระบบ</p>}
      <form onSubmit={submit} className="space-y-4">
        {errors.length > 0 && <ul role="alert" className="list-disc rounded-lg bg-red-50 py-2 pl-7 pr-3 text-sm text-red-700">{errors.map((m, i) => <li key={i}>{m}</li>)}</ul>}
        <label className="block text-sm font-medium">รหัสผ่านปัจจุบัน<input type="password" className={input} value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" /></label>
        <label className="block text-sm font-medium">รหัสผ่านใหม่<input type="password" className={input} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" /></label>
        <label className="block text-sm font-medium">ยืนยันรหัสผ่านใหม่<input type="password" className={input} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></label>
        <button disabled={busy} className="w-full rounded-lg bg-brand-600 py-2.5 font-medium text-white hover:bg-brand-700 disabled:opacity-60">{busy ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่านใหม่'}</button>
      </form>
    </div>
  );
}

