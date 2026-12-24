'use client';
import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { DatePicker } from '@/app/components/ui/DatePicker';
import { PRESETS, type Preset } from '@/lib/finance/period';

export function PeriodPicker({ preset, from, to }: { preset: Preset; from: string; to: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [cFrom, setCFrom] = useState(from);
  const [cTo, setCTo] = useState(to);
  const [showCustom, setShowCustom] = useState(preset === 'custom');

  function go(range: Preset, f?: string, t?: string) {
    const next = new URLSearchParams(sp.toString());
    next.set('range', range);
    if (range === 'custom' && f && t) { next.set('from', f); next.set('to', t); } else { next.delete('from'); next.delete('to'); }
    router.push(`/analytics?${next.toString()}`);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Reporting period">
        {PRESETS.map(p => {
          const active = p.key === preset;
          return (
            <button
              key={p.key} type="button" aria-pressed={active}
              onClick={() => (p.key === 'custom' ? setShowCustom(true) : (setShowCustom(false), go(p.key)))}
              className={active ? 'btn !px-3 !py-1.5' : 'btn-secondary !px-3 !py-1.5'}
            >{p.label}</button>
          );
        })}
      </div>
      {showCustom && (
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div><label className="label">From</label><DatePicker value={cFrom} className="input" onChange={setCFrom} /></div>
          <div><label className="label">To</label><DatePicker value={cTo} className="input" onChange={setCTo} /></div>
          <button type="button" className="btn" disabled={!cFrom || !cTo} onClick={() => go('custom', cFrom, cTo)}>Apply</button>
        </div>
      )}
    </div>
  );
}
