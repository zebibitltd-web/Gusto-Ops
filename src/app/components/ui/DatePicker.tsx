'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/style.css';
import { parseYmd, toYmd, fmtDate, parseYm, fmtMonth, splitDateTime, joinDateTime, todayLagos } from '@/lib/utils/date-input';

/**
 * One calendar for the whole app. Values are plain strings in the SAME formats the native inputs used
 * ('YYYY-MM-DD', 'YYYY-MM', 'YYYY-MM-DDTHH:mm'), so forms and server actions need no changes.
 */
interface Common {
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}

const CalendarIcon = () => (
  <svg className="w-4 h-4 text-slate-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M8 7V3m8 4V3M4 11h16M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1z" />
  </svg>
);

/** Anchors a popover under (or above) its trigger, closes on outside click, Escape, resize or page scroll. */
function useAnchoredPopover(onClose: () => void, open: boolean) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; above: boolean } | null>(null);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) { setPos(null); return; }
    const r = btnRef.current.getBoundingClientRect();
    const width = 320, height = 360;
    const left = Math.min(Math.max(8, r.left), Math.max(8, window.innerWidth - width - 8));
    const above = r.bottom + height > window.innerHeight && r.top > height;
    setPos({ top: above ? r.top - 6 : r.bottom + 6, left, above });
  }, [open]);

  const close = useCallback(onClose, [onClose]);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (popRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      close();
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const scroll = (e: Event) => { if (!popRef.current?.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', down);
    document.addEventListener('touchstart', down);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', scroll, true);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('touchstart', down);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', scroll, true);
    };
  }, [open, close]);

  return { btnRef, popRef, pos };
}

function Popover({ pos, popRef, children }: { pos: { top: number; left: number; above: boolean } | null; popRef: React.RefObject<HTMLDivElement | null>; children: React.ReactNode }) {
  if (!pos || typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={popRef}
      role="dialog"
      style={{ position: 'fixed', top: pos.top, left: pos.left, transform: pos.above ? 'translateY(-100%)' : undefined, width: 320 }}
      className="z-[110] bg-white border border-slate-200 rounded-xl shadow-xl p-3"
    >
      {children}
    </div>,
    document.body,
  );
}

function Trigger({ btnRef, open, setOpen, label, placeholder, className, disabled, required, value }: {
  btnRef: React.RefObject<HTMLButtonElement | null>; open: boolean; setOpen: (b: boolean) => void; label: string;
  placeholder: string; className?: string; disabled?: boolean; required?: boolean; value: string;
}) {
  return (
    <div className="relative">
      <button
        ref={btnRef} type="button" disabled={disabled} aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`${className ?? 'input'} flex items-center justify-between gap-2 text-left min-h-11 sm:min-h-0`}
      >
        <span className={`min-w-0 flex-1 truncate whitespace-nowrap ${label ? 'text-slate-900' : 'text-slate-500'}`}>{label || placeholder}</span>
        <CalendarIcon />
      </button>
      {/* Invisible field so a form's native `required` validation still works. */}
      {required && <input tabIndex={-1} aria-hidden required value={value} onChange={() => {}} className="absolute inset-0 w-full opacity-0 pointer-events-none" />}
    </div>
  );
}

export function DatePicker({ value, onChange, min, max, required, disabled, className, placeholder = 'Select a date' }: Common & { min?: string; max?: string }) {
  const [open, setOpen] = useState(false);
  const { btnRef, popRef, pos } = useAnchoredPopover(() => setOpen(false), open);
  const selected = parseYmd(value);
  const minD = parseYmd(min), maxD = parseYmd(max);
  const startYear = Math.min(selected?.getFullYear() ?? 2026, minD?.getFullYear() ?? 2020, 2020);
  const endYear = Math.max(maxD?.getFullYear() ?? 0, selected?.getFullYear() ?? 0, new Date().getFullYear() + 2);

  return (
    <>
      <Trigger btnRef={btnRef} open={open} setOpen={setOpen} label={fmtDate(value)} placeholder={placeholder} className={className} disabled={disabled} required={required} value={value} />
      {open && (
        <Popover pos={pos} popRef={popRef}>
          <DayPicker
            mode="single" weekStartsOn={1} captionLayout="dropdown"
            startMonth={new Date(startYear, 0)} endMonth={new Date(endYear, 11)}
            selected={selected} defaultMonth={selected ?? maxD ?? new Date()}
            disabled={[...(minD ? [{ before: minD }] : []), ...(maxD ? [{ after: maxD }] : [])]}
            onSelect={d => { if (d) { onChange(toYmd(d)); setOpen(false); } }}
          />
          <div className="flex justify-between pt-2 mt-1 border-t border-slate-100 text-xs">
            <button type="button" className="text-teal-700 hover:underline" onClick={() => {
              const t = todayLagos();
              if ((!min || t >= min) && (!max || t <= max)) { onChange(t); setOpen(false); }
            }}>Today</button>
            {!required && value && <button type="button" className="text-slate-500 hover:underline" onClick={() => { onChange(''); setOpen(false); }}>Clear</button>}
          </div>
        </Popover>
      )}
    </>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function MonthPicker({ value, onChange, required, disabled, className, placeholder = 'Select a month', max }: Common & { max?: string }) {
  const [open, setOpen] = useState(false);
  const { btnRef, popRef, pos } = useAnchoredPopover(() => setOpen(false), open);
  const cur = parseYm(value);
  const [year, setYear] = useState(cur?.year ?? new Date().getFullYear());
  useEffect(() => { if (open) setYear(parseYm(value)?.year ?? new Date().getFullYear()); }, [open, value]);
  const maxYm = parseYm(max);
  const blocked = (m: number) => !!maxYm && (year > maxYm.year || (year === maxYm.year && m > maxYm.month));

  return (
    <>
      <Trigger btnRef={btnRef} open={open} setOpen={setOpen} label={fmtMonth(value)} placeholder={placeholder} className={className} disabled={disabled} required={required} value={value} />
      {open && (
        <Popover pos={pos} popRef={popRef}>
          <div className="flex items-center justify-between mb-2">
            <button type="button" className="btn-sm" onClick={() => setYear(y => y - 1)} aria-label="Previous year">‹</button>
            <span className="font-semibold text-sm">{year}</span>
            <button type="button" className="btn-sm" onClick={() => setYear(y => y + 1)} aria-label="Next year" disabled={!!maxYm && year >= maxYm.year}>›</button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {MONTHS.map((label, i) => {
              const m = i + 1;
              const isSel = cur?.year === year && cur.month === m;
              return (
                <button key={label} type="button" disabled={blocked(m)}
                  onClick={() => { onChange(`${year}-${String(m).padStart(2, '0')}`); setOpen(false); }}
                  className={`py-2 rounded-lg text-sm ${isSel ? 'bg-teal-600 text-white font-semibold' : 'hover:bg-slate-100 text-slate-700'} disabled:opacity-30 disabled:hover:bg-transparent`}>
                  {label}
                </button>
              );
            })}
          </div>
        </Popover>
      )}
    </>
  );
}

export function DateTimePicker({ value, onChange, min, max, required, disabled, className, placeholder = 'Select date' }: Common & { min?: string; max?: string }) {
  const { date, time } = splitDateTime(value);
  return (
    <div className="flex gap-2">
      <div className="flex-1 min-w-0">
        <DatePicker value={date} min={min?.slice(0, 10)} max={max?.slice(0, 10)} required={required} disabled={disabled} className={className} placeholder={placeholder}
          onChange={d => onChange(joinDateTime(d, time || '09:00'))} />
      </div>
      {/* Time of day stays a native time control (hours/minutes), which is fast on phones. */}
      <input type="time" className="input w-28 shrink-0" value={time} disabled={disabled || !date} onChange={e => onChange(joinDateTime(date, e.target.value))} />
    </div>
  );
}
