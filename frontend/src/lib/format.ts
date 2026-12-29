export const ASSET_STATUS_LABEL: Record<string, string> = {
  available: 'พร้อมใช้งาน',
  in_use: 'กำลังใช้งาน',
  borrowed: 'ถูกยืม',
  repairing: 'กำลังซ่อม / ชำรุด',
  retired: 'ปลดระวางแล้ว',
  lost: 'สูญหาย',
};

export const ASSET_STATUS_TONE: Record<string, 'green' | 'amber' | 'red' | 'slate' | 'blue'> = {
  available: 'green',
  in_use: 'blue',
  borrowed: 'amber',
  repairing: 'red',
  retired: 'slate',
  lost: 'red',
};

export const DISPOSAL_REASON_LABEL: Record<string, string> = {
  end_of_life: 'ครบอายุการใช้งาน',
  irreparable: 'ชำรุดซ่อมไม่ได้',
  not_cost_effective: 'ไม่คุ้มค่าต่อการซ่อม',
  lost: 'สูญหาย',
  other: 'อื่น ๆ',
};

export const BORROW_STATUS_LABEL: Record<string, string> = {
  pending: 'รออนุมัติ',
  approved: 'อนุมัติแล้ว (รอส่งมอบ)',
  rejected: 'ไม่อนุมัติ',
  cancelled: 'ยกเลิกคำขอ',
  handed_over: 'ส่งมอบแล้ว (กำลังยืม)',
  returned: 'คืนครบแล้ว',
};

export const REQUISITION_STATUS_LABEL: Record<string, string> = {
  pending: 'รออนุมัติ',
  approved: 'อนุมัติแล้ว (รอจ่ายวัสดุ)',
  rejected: 'ไม่อนุมัติ',
  cancelled: 'ยกเลิกคำขอ',
  issued: 'จ่ายวัสดุแล้ว',
};

export const REPAIR_STATUS_LABEL: Record<string, string> = {
  pending_review: 'รอตรวจสอบ',
  in_progress: 'กำลังซ่อม (ภายใน)',
  sent_external: 'ส่งซ่อมภายนอก',
  completed: 'ซ่อมเสร็จ',
  unrepairable: 'ซ่อมไม่ได้',
};

export const REPAIR_URGENCY_LABEL: Record<string, string> = {
  low: 'ไม่เร่งด่วน',
  normal: 'ปกติ',
  high: 'ด่วน',
  critical: 'ด่วนมาก',
};

export const REPAIR_URGENCY_TONE: Record<string, 'slate' | 'blue' | 'amber' | 'red'> = {
  low: 'slate',
  normal: 'blue',
  high: 'amber',
  critical: 'red',
};

export const REPAIR_TYPE_LABEL: Record<string, string> = {
  in_house: 'ซ่อมภายใน (In-house)',
  external: 'ส่งซ่อมภายนอก (External)',
};

/** Today's date on this device as YYYY-MM-DD (toISOString() would give yesterday before 07:00 in Thailand). */
export function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatMoney(val: number | null | undefined): string {
  if (val == null || Number.isNaN(Number(val))) return '-';
  return Number(val).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ฿';
}

export function formatDate(val: string | null | undefined): string {
  if (!val) return '-';
  const d = new Date(val.length === 10 ? `${val}T00:00:00` : val.endsWith('Z') ? val : `${val}Z`);
  if (Number.isNaN(d.getTime())) return val;
  return d.toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(val: string | null | undefined): string {
  if (!val) return '-';
  const d = new Date(val.endsWith('Z') || val.includes('T') ? val : `${val.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return val;
  return d.toLocaleString('th-TH', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

