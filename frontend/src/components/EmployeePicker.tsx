import { KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useDebounced } from '../lib/hooks';
import type { PageInfo } from './ui';

export interface EmployeeOption {
  id: number; employeeCode: string; firstName: string; lastName: string; departmentName: string | null;
}
const PAGE_SIZE = 20;
const labelOf = (e: EmployeeOption) => `${e.employeeCode} - ${e.firstName} ${e.lastName}`;

/** Searchable employee selector. Searches on the server and loads 20 at a time, so there is no limit on staff size. */
export function EmployeePicker({ label, value, onChange, initialLabel = '', onlyWithoutAccount, clearable }: {
  label: string;
  value: string;
  onChange: (id: string) => void;
  initialLabel?: string;
  onlyWithoutAccount?: boolean;
  clearable?: boolean;
}) {
  const id = useId();
  const [selectedLabel, setSelectedLabel] = useState(value ? initialLabel : '');
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<EmployeeOption[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [active, setActive] = useState(-1);
  const seq = useRef(0);
  const listRef = useRef<HTMLUListElement | null>(null);

  function load(nextPage: number) {
    const mine = ++seq.current;
    setLoading(true); setError('');
    const p = new URLSearchParams({ status: 'active', page: String(nextPage), pageSize: String(PAGE_SIZE) });
    if (q) p.set('search', q);
    if (onlyWithoutAccount) p.set('hasAccount', 'false');
    api<{ items: EmployeeOption[]; pagination: PageInfo }>(`/employees?${p}`)
      .then((d) => {
        if (mine !== seq.current) return;
        setItems((s) => (nextPage === 1 ? d.items : [...s, ...d.items]));
        setTotal(d.pagination.total);
        setPage(nextPage);
        if (nextPage === 1) setActive(-1);
      })
      .catch((e) => { if (mine === seq.current) setError(e?.message ?? 'โหลดรายชื่อไม่สำเร็จ'); })
      .finally(() => { if (mine === seq.current) setLoading(false); });
  }

  useEffect(() => {
    if (open) load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, q, onlyWithoutAccount]);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function close() { setOpen(false); setText(''); }
  function choose(e: EmployeeOption) {
    setSelectedLabel(labelOf(e));
    onChange(String(e.id));
    close();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      else setActive((a) => Math.min(a + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && open) {
      e.preventDefault(); // choose an employee instead of submitting the form
      if (text.trim() !== q || loading) return; // results on screen are not for the current text yet
      const pick = items[active] ?? (items.length === 1 ? items[0] : undefined);
      if (pick) choose(pick);
    } else if (e.key === 'Escape' && open) {
      e.nativeEvent.stopPropagation(); // close the list, not the whole dialog
      close();
    }
  }

  return (
    <div className="text-sm" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) close(); }}>
      <label htmlFor={id} className="block font-medium">{label}</label>
      <div className="relative mt-1">
        <div className="flex gap-2">
          <input
            id={id} className="input" autoComplete="off"
            role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list"
            aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
            placeholder={selectedLabel || 'พิมพ์ชื่อหรือรหัสพนักงานเพื่อค้นหา'}
            value={open ? text : selectedLabel}
            onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
            onChange={(e) => { setText(e.target.value); setOpen(true); }}
            onKeyDown={onKeyDown}
          />
          {clearable && value && (
            <button type="button" className="btn-secondary whitespace-nowrap" onClick={() => { setSelectedLabel(''); onChange(''); close(); }}>ล้าง</button>
          )}
        </div>
        {open && (
          <div className="absolute z-10 mt-1 w-full rounded-lg border border-slate-200 bg-white shadow-lg">
            <ul id={`${id}-list`} ref={listRef} role="listbox" aria-label={label} className="max-h-56 overflow-y-auto py-1">
              {items.map((e, i) => (
                <li
                  key={e.id} id={`${id}-${i}`} role="option" aria-selected={i === active}
                  className={`cursor-pointer px-3 py-1.5 ${i === active ? 'bg-brand-50' : 'hover:bg-slate-50'} ${String(e.id) === value ? 'font-semibold text-brand-700' : ''}`}
                  onMouseDown={(ev) => ev.preventDefault()} onClick={() => choose(e)}
                >
                  {labelOf(e)} <span className="text-xs font-normal text-slate-500">({e.departmentName ?? 'ไม่ระบุแผนก'})</span>
                </li>
              ))}
            </ul>
            {error && <div className="px-3 py-2 text-red-600">{error}</div>}
            {!error && !loading && items.length === 0 && <div className="px-3 py-3 text-center text-slate-500">ไม่พบพนักงาน</div>}
            {loading && <div className="px-3 py-2 text-center text-xs text-slate-500">กำลังค้นหา...</div>}
            {!loading && items.length > 0 && (
              <div className="flex items-center justify-between border-t border-slate-100 px-3 py-1.5 text-xs text-slate-500">
                <span>แสดง {items.length} จาก {total} คน</span>
                {items.length < total && (
                  <button type="button" className="font-medium text-brand-600 hover:underline" onMouseDown={(ev) => ev.preventDefault()} onClick={() => load(page + 1)}>แสดงเพิ่ม</button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
