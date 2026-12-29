import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useFetch } from '../lib/hooks';
import { formatDate, formatDateTime } from '../lib/format';

interface HandoverDocument {
  id: number;
  docNo: string;
  docType: 'assignment' | 'borrow';
  issuedAt: string;
  companyName: string;
  handedOverAt: string | null;
  giverName: string | null;
  receiver: { code: string; name: string; position: string | null; departmentName: string | null; phone: string | null };
  borrow: { requestNo: string; reason: string; neededDate: string; expectedReturnDate: string | null } | null;
  items: {
    assetCode: string;
    name: string;
    categoryName: string;
    brand: string | null;
    model: string | null;
    serialNumber: string | null;
    note: string | null;
  }[];
}

/** A4 preview of a handover document. Shown without the app menu so that only the sheet is printed. */
export default function HandoverDocumentPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data: doc, loading, error } = useFetch(() => api<HandoverDocument>(`/handover-documents/${id}`), [id]);

  // The browser suggests the page title as the file name when saving as PDF.
  useEffect(() => {
    if (!doc) return;
    const previous = document.title;
    document.title = `ใบส่งมอบ ${doc.docNo}`;
    return () => { document.title = previous; };
  }, [doc]);

  const isBorrow = doc?.docType === 'borrow';
  const back = () => (window.history.length > 1 ? nav(-1) : nav('/'));

  return (
    <div className="min-h-screen bg-slate-200 print:min-h-0 print:bg-white">
      <style>{'@page { size: A4; margin: 15mm; }'}</style>

      <div className="sticky top-0 border-b border-slate-300 bg-white print:hidden">
        <div className="mx-auto flex max-w-[210mm] flex-wrap items-center justify-between gap-2 px-4 py-3">
          <button className="btn-secondary" onClick={back}>← กลับ</button>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-slate-500 sm:inline">บันทึกเป็น PDF ได้จากหน้าต่างพิมพ์</span>
            <button className="btn-primary" disabled={!doc} onClick={() => window.print()}>พิมพ์ / บันทึก PDF</button>
          </div>
        </div>
      </div>

      {loading && <p className="py-12 text-center text-sm text-slate-600">กำลังโหลดใบส่งมอบ...</p>}
      {error && <p role="alert" className="py-12 text-center text-sm text-red-700">{error}</p>}

      {doc && (
        <article className="mx-auto my-6 min-h-[297mm] max-w-[210mm] bg-white p-[15mm] text-sm text-black shadow print:m-0 print:min-h-0 print:max-w-none print:p-0 print:shadow-none">
          <header className="flex items-start justify-between gap-4 border-b-2 border-black pb-3">
            <div>
              <div className="font-semibold">{doc.companyName}</div>
              <h1 className="mt-1 text-xl font-bold">{isBorrow ? 'ใบส่งมอบอุปกรณ์ IT (ยืมใช้งาน)' : 'ใบส่งมอบทรัพย์สิน IT'}</h1>
            </div>
            <div className="shrink-0 text-right">
              <div>เลขที่ <strong>{doc.docNo}</strong></div>
              <div>วันที่ออกเอกสาร {formatDate(doc.issuedAt.replace(' ', 'T'))}</div>
            </div>
          </header>

          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1.5">
            <Info label="ผู้รับมอบ" value={`${doc.receiver.name} (${doc.receiver.code})`} />
            <Info label="แผนก" value={doc.receiver.departmentName} />
            <Info label="ตำแหน่ง" value={doc.receiver.position} />
            <Info label="โทรศัพท์" value={doc.receiver.phone} />
            <Info label="วันที่ส่งมอบ" value={formatDateTime(doc.handedOverAt)} />
            <Info label="ผู้ส่งมอบ" value={doc.giverName} />
            {doc.borrow && (
              <>
                <Info label="เลขที่ใบยืม" value={doc.borrow.requestNo} />
                <Info label="กำหนดคืน" value={formatDate(doc.borrow.expectedReturnDate)} />
                <div className="col-span-2"><Info label="เหตุผลการยืม" value={doc.borrow.reason} /></div>
              </>
            )}
          </dl>

          <table className="mt-5 w-full border-collapse [&_td]:border [&_td]:border-black [&_td]:px-2 [&_td]:py-1.5 [&_td]:align-top [&_th]:border [&_th]:border-black [&_th]:px-2 [&_th]:py-1.5 [&_th]:text-left">
            <thead>
              <tr><th className="w-12">ลำดับ</th><th>รหัสทรัพย์สิน</th><th>รายการ</th><th>ยี่ห้อ / รุ่น</th><th>Serial Number</th></tr>
            </thead>
            <tbody>
              {doc.items.map((it, i) => (
                <tr key={it.assetCode} className="break-inside-avoid">
                  <td className="text-center">{i + 1}</td>
                  <td className="whitespace-nowrap">{it.assetCode}</td>
                  <td>
                    {it.name}
                    <div className="text-xs">{it.categoryName}</div>
                    {it.note && <div className="text-xs">หมายเหตุ: {it.note}</div>}
                  </td>
                  <td>{[it.brand, it.model].filter(Boolean).join(' ') || '-'}</td>
                  <td className="break-all">{it.serialNumber ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-right">รวม {doc.items.length} รายการ</p>

          <div className="break-inside-avoid">
            <p className="mt-5 leading-relaxed">
              ข้าพเจ้าได้รับทรัพย์สินตามรายการข้างต้นครบถ้วนแล้ว และจะดูแลรักษาให้อยู่ในสภาพดี
              {isBorrow ? ' พร้อมส่งคืนตามกำหนด' : ' พร้อมส่งคืนเมื่อพ้นหน้าที่หรือเมื่อได้รับแจ้งจากฝ่าย IT'}
            </p>
            <div className="mt-14 grid grid-cols-2 gap-10 text-center">
              <Signature role="ผู้ส่งมอบ" name={doc.giverName} />
              <Signature role="ผู้รับมอบ" name={doc.receiver.name} />
            </div>
          </div>
        </article>
      )}
    </div>
  );
}

function Info({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex gap-2">
      <dt className="w-24 shrink-0 font-semibold">{label}</dt>
      <dd className="min-w-0 break-words">{value || '-'}</dd>
    </div>
  );
}

function Signature({ role, name }: { role: string; name: string | null }) {
  return (
    <div>
      <div>ลงชื่อ ........................................................</div>
      <div className="mt-2">({name || '........................................'})</div>
      <div className="mt-1">{role}</div>
      <div className="mt-2">วันที่ ........ / ........ / ............</div>
    </div>
  );
}
