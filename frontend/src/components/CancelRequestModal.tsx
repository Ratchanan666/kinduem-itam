import { FormEvent, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useToast } from '../lib/toast';
import { Field, Modal } from './ui';

/** Cancels a borrow or requisition request. A reason is required once the request has been approved. */
export function CancelRequestModal({ title, url, requestNo, approved, onClose, onSaved }: {
  title: string; url: string; requestNo: string; approved: boolean; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (approved && !reason.trim()) return setErr('กรุณาระบุเหตุผลในการยกเลิกคำขอที่อนุมัติแล้ว');
    setBusy(true); setErr('');
    try {
      await api(url, { method: 'POST', body: { reason: reason.trim() || null } });
      toast('success', `ยกเลิกคำขอ ${requestNo} แล้ว`);
      onSaved();
    } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'ยกเลิกไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        {err && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        <p className="text-slate-600">
          ต้องการยกเลิกคำขอ <strong>{requestNo}</strong> ใช่หรือไม่?
          {approved && ' คำขอนี้ได้รับอนุมัติแล้ว เมื่อยกเลิกจะนำกลับมาใช้อีกไม่ได้ ต้องส่งคำขอใหม่'}
        </p>
        <Field label={`เหตุผลการยกเลิก ${approved ? '*' : '(ไม่บังคับ)'}`}>
          <textarea rows={2} maxLength={255} className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="เช่น วัสดุหมด อุปกรณ์ชำรุด หรือไม่ต้องการใช้แล้ว" />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>ปิด</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'กำลังดำเนินการ...' : 'ยืนยันยกเลิก'}</button>
        </div>
      </form>
    </Modal>
  );
}
