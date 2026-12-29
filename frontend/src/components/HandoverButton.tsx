import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useToast } from '../lib/toast';

/** Opens the printable handover document; the server gives it a number the first time. */
export function HandoverButton({ target, className = '' }: {
  target: { assignmentId: number } | { borrowRequestId: number };
  className?: string;
}) {
  const nav = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function open() {
    setBusy(true);
    try {
      const doc = await api<{ id: number }>('/handover-documents', { method: 'POST', body: target });
      nav(`/handover-documents/${doc.id}`);
    } catch (e) {
      toast('error', e instanceof ApiError ? e.message : 'เปิดใบส่งมอบไม่สำเร็จ');
      setBusy(false);
    }
  }

  return (
    <button type="button" className={`btn-secondary whitespace-nowrap text-xs ${className}`} disabled={busy} onClick={open}>
      ใบส่งมอบ
    </button>
  );
}
