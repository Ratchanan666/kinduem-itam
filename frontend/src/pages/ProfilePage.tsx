import { FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useFetch } from '../lib/hooks';
import { useToast } from '../lib/toast';
import { Field } from '../components/ui';

interface OwnEmployee {
  employeeCode: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  departmentName: string | null;
  position: string | null;
}

export default function ProfilePage() {
  const { user } = useAuth();
  const toast = useToast();
  const profile = useFetch(() => api<{ employee: OwnEmployee | null }>('/auth/profile'), []);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const emp = profile.data?.employee;
  useEffect(() => {
    setEmail(emp?.email ?? '');
    setPhone(emp?.phone ?? '');
  }, [emp]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      await api('/auth/profile', { method: 'PUT', body: { email: email.trim(), phone: phone.trim() } });
      toast('success', 'บันทึกข้อมูลส่วนตัวแล้ว');
      profile.reload();
    } catch (ex) {
      setErr(ex instanceof ApiError ? ex.details?.[0]?.message ?? ex.message : 'บันทึกไม่สำเร็จ');
    } finally { setBusy(false); }
  }

  const info: [string, string | null | undefined][] = [
    ['ชื่อผู้ใช้', user?.username],
    ['บทบาท', user?.roleName],
    ...(emp ? ([
      ['รหัสพนักงาน', emp.employeeCode],
      ['ชื่อ–นามสกุล', `${emp.firstName} ${emp.lastName}`],
      ['แผนก', emp.departmentName],
      ['ตำแหน่ง', emp.position],
    ] as [string, string | null][]) : []),
  ];

  return (
    <div className="mx-auto max-w-xl space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold">ข้อมูลส่วนตัว</h2>
      <dl className="grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2">
        {info.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="font-medium">{value || '-'}</dd>
          </div>
        ))}
      </dl>
      {profile.loading && !profile.data && <p className="text-sm text-slate-500">กำลังโหลด...</p>}
      {profile.error && <p role="alert" className="text-sm text-red-600">{profile.error}</p>}
      {profile.data && !emp && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          บัญชีนี้ยังไม่ได้ผูกกับข้อมูลพนักงาน จึงไม่มีอีเมลและเบอร์โทรให้แก้ไข กรุณาติดต่อผู้ดูแลระบบ
        </p>
      )}
      {emp && (
        <form onSubmit={submit} className="space-y-3 text-sm">
          {err && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{err}</div>}
          <Field label="อีเมล">
            <input type="email" className="input" maxLength={150} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="เบอร์โทรศัพท์">
            <input type="tel" className="input" maxLength={30} autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <p className="text-xs text-slate-500">ชื่อ แผนก และตำแหน่ง แก้ไขได้โดยผู้ดูแลระบบเท่านั้น</p>
          <div className="flex justify-end">
            <button className="btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}</button>
          </div>
        </form>
      )}
    </div>
  );
}
