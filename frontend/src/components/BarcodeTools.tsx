import { FormEvent, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import JsBarcode from 'jsbarcode';
import { BrowserMultiFormatReader, BrowserQRCodeSvgWriter, IScannerControls } from '@zxing/browser';
import { api, ApiError } from '../lib/api';
import { ASSET_STATUS_LABEL, ASSET_STATUS_TONE, formatDate } from '../lib/format';
import { Badge, Modal } from './ui';

export function BarcodeSvg({ value, height = 44, width = 1.6 }: { value: string; height?: number; width?: number }) {
  const ref = useRef<SVGSVGElement | null>(null);
  useEffect(() => {
    if (!ref.current || !value) return;
    try {
      JsBarcode(ref.current, value, {
        format: 'CODE128',
        width,
        height,
        displayValue: true,
        fontSize: 13,
        margin: 6,
      });
    } catch {
      // ignore invalid sequence
    }
  }, [value, height, width]);
  return <svg ref={ref} className="mx-auto max-w-full" />;
}

/** QR Code holding the asset code, the same value as the barcode, so either one can be scanned. */
export function QrSvg({ value, size = 96 }: { value: string; size?: number }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!ref.current || !value) return;
    try {
      const svg = new BrowserQRCodeSvgWriter().write(value, 0, 0); // one unit per square, scaled by the viewBox
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
      svg.setAttribute('shape-rendering', 'crispEdges');
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', `QR Code ${value}`);
      ref.current.replaceChildren(svg);
    } catch {
      ref.current.replaceChildren();
    }
  }, [value, size]);
  return <div ref={ref} className="qr flex justify-center" />;
}

type LabelFormat = 'barcode' | 'qr' | 'both';

export interface BarcodeLabelItem {
  id: number;
  assetCode: string;
  name: string;
  categoryName: string;
  serialNumber?: string | null;
  departmentName?: string | null;
  locationName?: string | null;
}

export function BarcodePrintModal({
  companyName,
  items,
  onClose,
}: {
  companyName: string;
  items: BarcodeLabelItem[];
  onClose: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [format, setFormat] = useState<LabelFormat>('barcode');

  function printLabels() {
    if (!containerRef.current) return;
    const win = window.open('', '_blank', 'width=860,height=640');
    if (!win) return;
    const html = `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>พิมพ์สติกเกอร์ Barcode / QR Code - KINDUEM</title>
  <style>
    * { box-sizing: border-box; font-family: "Sarabun", "Tahoma", sans-serif; }
    body { margin: 12px; color: #0f172a; }
    .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
    .label { border: 1px solid #334155; border-radius: 6px; padding: 8px 10px; text-align: center; page-break-inside: avoid; }
    .co { font-size: 10px; font-weight: 700; color: #1e3a8a; letter-spacing: 0.2px; }
    .nm { font-size: 12px; font-weight: 600; margin: 2px 0 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .meta { font-size: 10px; color: #475569; margin-top: 2px; }
    svg { max-width: 100%; height: auto; }
    .code { font-family: monospace; font-size: 12px; font-weight: 600; }
    @media print { body { margin: 0; } }
  </style>
</head>
<body>
  <div class="grid">${containerRef.current.innerHTML}</div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
  }

  return (
    <Modal title={`พิมพ์สติกเกอร์ Barcode / QR Code (${items.length} รายการ)`} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-sm">
            รูปแบบ
            <select className="input w-auto" value={format} onChange={(e) => setFormat(e.target.value as LabelFormat)}>
              <option value="barcode">Barcode (Code 128)</option>
              <option value="qr">QR Code</option>
              <option value="both">Barcode และ QR Code</option>
            </select>
          </label>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>ปิด</button>
            <button type="button" className="btn-primary" onClick={printLabels}>สั่งพิมพ์ (Print)</button>
          </div>
        </div>
        <div ref={containerRef} className="grid max-h-[60vh] grid-cols-1 gap-3 overflow-y-auto sm:grid-cols-2">
          {items.map((item) => (
            <div key={item.id} className="label rounded-lg border border-slate-300 bg-white p-3 text-center">
              <div className="co text-xs font-bold text-brand-900">{companyName}</div>
              <div className="nm truncate text-sm font-semibold text-slate-800">{item.name}</div>
              {format !== 'barcode' && <QrSvg value={item.assetCode} />}
              {format === 'qr'
                ? <div className="code font-mono text-sm font-semibold">{item.assetCode}</div>
                : <BarcodeSvg value={item.assetCode} height={40} width={1.5} />}
              <div className="meta text-xs text-slate-500">
                {item.categoryName}
                {item.serialNumber ? ` • SN: ${item.serialNumber}` : ''}
                {item.locationName ? ` • ${item.locationName}` : ''}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}

interface ScannedAsset {
  id: number;
  assetCode: string;
  name: string;
  categoryName: string;
  brand: string | null;
  model: string | null;
  serialNumber: string | null;
  status: string;
  currentEmployeeName: string | null;
  currentEmployeeCode: string | null;
  departmentName: string | null;
  locationName: string | null;
  warrantyEndDate: string | null;
  endOfLifeDate: string | null;
}

export function BarcodeScannerModal({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const [useCamera, setUseCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [found, setFound] = useState<ScannedAsset | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  async function lookup(raw: string) {
    const clean = raw.trim();
    if (!clean) return;
    setBusy(true);
    setError('');
    setFound(null);
    try {
      const r = await api<{ asset: ScannedAsset }>(`/assets/scan/${encodeURIComponent(clean)}`);
      setFound(r.asset);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'ไม่พบข้อมูลทรัพย์สิน');
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    lookup(code);
  }

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!useCamera || !videoRef.current) {
      controlsRef.current?.stop();
      controlsRef.current = null;
      return;
    }
    let cancelled = false;
    const reader = new BrowserMultiFormatReader();
    reader
      .decodeFromVideoDevice(undefined, videoRef.current, (result) => {
        if (result && !cancelled) {
          const text = result.getText();
          setCode(text);
          setUseCamera(false);
          lookup(text);
        }
      })
      .then((ctrl) => {
        if (cancelled) ctrl.stop();
        else controlsRef.current = ctrl;
      })
      .catch(() => {
        if (!cancelled) {
          setError('ไม่สามารถเปิดกล้องได้ กรุณาอนุญาตการใช้กล้องหรือใช้เครื่องสแกน USB / พิมพ์รหัส');
          setUseCamera(false);
        }
      });

    return () => {
      cancelled = true;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [useCamera]);

  return (
    <Modal title="สแกนและตรวจสอบ Barcode / QR Code ทรัพย์สิน" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600">
          รองรับเครื่องยิงบาร์โค้ด (USB / Bluetooth Scanner) โดยยิงที่ช่องด้านล่างได้ทันที หรือเปิดกล้องเพื่อสแกน Barcode หรือ QR Code
        </p>
        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            ref={inputRef}
            className="input font-mono uppercase"
            placeholder="สแกนหรือกรอกรหัส เช่น NB-2026-0001"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <button className="btn-primary whitespace-nowrap" disabled={busy || !code.trim()}>
            {busy ? 'กำลังค้นหา...' : 'ค้นหา'}
          </button>
        </form>

        <div>
          <button type="button" className="btn-secondary text-xs" onClick={() => setUseCamera((v) => !v)}>
            {useCamera ? 'ปิดกล้องสแกน' : 'เปิดกล้องสแกน Barcode / QR Code'}
          </button>
        </div>

        {useCamera && (
          <div className="overflow-hidden rounded-lg border border-slate-300 bg-black">
            <video ref={videoRef} className="h-56 w-full object-cover" muted playsInline />
          </div>
        )}

        {error && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{error}</div>}

        {found && (
          <div className="space-y-3 rounded-xl border border-brand-100 bg-brand-50/40 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-xs font-semibold text-brand-700">{found.assetCode}</div>
                <div className="text-base font-semibold text-slate-900">{found.name}</div>
                <div className="text-xs text-slate-500">
                  {found.categoryName} {[found.brand, found.model].filter(Boolean).join(' ')}
                  {found.serialNumber ? ` • SN: ${found.serialNumber}` : ''}
                </div>
              </div>
              <Badge tone={ASSET_STATUS_TONE[found.status] ?? 'slate'}>
                {ASSET_STATUS_LABEL[found.status] ?? found.status}
              </Badge>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-slate-200 pt-2 text-xs">
              <div>
                <dt className="text-slate-500">ผู้ครอบครองปัจจุบัน</dt>
                <dd className="font-medium text-slate-800">
                  {found.currentEmployeeName ? `${found.currentEmployeeName} (${found.currentEmployeeCode})` : 'ไม่มีผู้ครอบครอง (คลัง IT)'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">สถานที่ / แผนก</dt>
                <dd className="font-medium text-slate-800">
                  {[found.locationName, found.departmentName].filter(Boolean).join(' • ') || '-'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">วันหมดประกัน</dt>
                <dd className="text-slate-700">{formatDate(found.warrantyEndDate)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">ครบอายุการใช้งาน</dt>
                <dd className="text-slate-700">{formatDate(found.endOfLifeDate)}</dd>
              </div>
            </dl>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  onClose();
                  nav(`/assets/${found.id}`);
                }}
              >
                เปิดหน้ารายละเอียดทรัพย์สิน
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

