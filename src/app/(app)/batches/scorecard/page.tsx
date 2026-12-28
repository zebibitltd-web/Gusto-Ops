import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionScope } from '@/lib/sites';
import { getScorecard, COMPARE_AGES } from '@/server/services/scorecard.service';
import { BackButton } from '@/app/components/ui/BackButton';
import type { ScoreRow } from '@/lib/automation/scorecard';

export const dynamic = 'force-dynamic';

const n0 = (n: number) => Math.round(n).toLocaleString('en-US');
const pct = (n: number | null) => (n === null ? '—' : `${n.toFixed(0)}%`);
const g = (n: number | null) => (n === null ? '—' : n >= 100 ? `${n0(n)} g` : `${n.toFixed(1)} g`);

export default async function ScorecardPage({ searchParams }: { searchParams: Promise<{ age?: string; closed?: string }> }) {
  const q = await searchParams;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/batches');

  const requested = Number(q.age);
  const age = (COMPARE_AGES as readonly number[]).includes(requested) ? requested : 60;
  const showClosed = q.closed === '1';
  const card = await getScorecard(scope.siteIds, age);
  const rows = card.rows
    .filter(r => showClosed || r.status === 'ACTIVE' || r.status === 'HARVESTING')
    .sort((a, b) => Number(b.readyToJudge) - Number(a.readyToJudge) || (b.weightAtAgeG ?? -1) - (a.weightAtAgeG ?? -1));
  const href = (a: number, c: boolean) => `/batches/scorecard?age=${a}${c ? '&closed=1' : ''}`;

  return (
    <div className="space-y-5 max-w-6xl mx-auto animate-fade-in">
      <BackButton href="/batches" label="Batches" />
      <div className="page-header">
        <div>
          <h1 className="page-title">Pond scorecard</h1>
          <p className="page-subtitle">Survival, growth at the same age and fish sent on, from counted and weighed records only</p>
        </div>
      </div>

      <section className="card p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-slate-600">Compare weight at age</span>
          {COMPARE_AGES.map(a => (
            <Link key={a} href={href(a, showClosed)} className={`${a === age ? 'btn' : 'btn-secondary'} btn-sm`}>{a} d</Link>
          ))}
          <Link href={href(age, !showClosed)} className="btn-secondary btn-sm ml-auto">{showClosed ? 'Hide closed batches' : 'Include closed batches'}</Link>
        </div>
        <p className="text-xs text-slate-500">
          Age counts from the hatch date where one is recorded, otherwise from stocking. A weight is shown only where the batch was actually weighed on either side of that age.
          {card.medianWeightAtAge !== null && <> Median at {age} d: <strong>{g(card.medianWeightAtAge)}</strong>.</>}
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">By batch</h2>
        {rows.length === 0 ? <div className="card p-6 text-sm text-slate-500">No batches to show.</div> : (
          <div className="card overflow-x-auto">
            <table className="data-table min-w-[900px]">
              <thead>
                <tr>
                  <th>Batch</th><th>Age</th><th className="text-right">Fish in</th><th className="text-right">Alive</th><th className="text-right">Survival</th>
                  <th className="text-right">At {age} d</th><th className="text-right">Weight now</th><th className="text-right">Growth/day</th><th className="text-right">Sent on</th><th>Records</th>
                </tr>
              </thead>
              <tbody>{rows.map(r => <Row key={r.id} r={r} median={card.medianWeightAtAge} />)}</tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-slate-500">Rows marked “not ranked” are too young or have no weigh-in yet. They are listed last and never compared.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">By fish origin</h2>
        <div className="card overflow-x-auto">
          <table className="data-table min-w-[760px]">
            <thead>
              <tr><th>Origin</th><th className="text-right">Bought in</th><th className="text-right">Deaths</th><th className="text-right">Alive</th><th className="text-right">Sold</th><th className="text-right">Survival</th><th className="text-right">Sent on at first sort</th><th className="text-right">Mean weight now</th></tr>
            </thead>
            <tbody>
              {card.origins.map(o => (
                <tr key={o.key}>
                  <td>
                    <div className="font-medium text-slate-900">{o.lotId ? (o.supplierName ?? 'Lot') : 'No lot recorded'}</div>
                    <div className="text-xs text-slate-500">
                      {o.hatchDate ? `Hatched ${o.hatchDate.toISOString().slice(0, 10)}` : 'No hatch date'}{o.purchasePricePerFish !== null && ` · ₦${n0(o.purchasePricePerFish)}/fish`} · {o.batches} batch{o.batches === 1 ? '' : 'es'}
                    </div>
                    {o.unaccounted !== 0 && <div className="text-xs text-amber-700">{n0(Math.abs(o.unaccounted))} fish {o.unaccounted > 0 ? 'not found in later records' : 'more than were bought in'}. Check transfers or mixed lots.</div>}
                    {o.estimatedLoss > 0 && <div className="text-xs text-amber-700">{n0(o.estimatedLoss)} early losses are estimates.</div>}
                  </td>
                  <td className="text-right tabular-nums">{n0(o.boughtIn)}</td><td className="text-right tabular-nums">{n0(o.deaths)}</td>
                  <td className="text-right tabular-nums">{n0(o.alive)}</td><td className="text-right tabular-nums">{n0(o.harvested)}</td>
                  <td className="text-right tabular-nums">{pct(o.survivalPct)}</td><td className="text-right tabular-nums">{pct(o.sentOnShare)}</td><td className="text-right tabular-nums">{g(o.meanWeightG)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-slate-500">Fish are counted in once, at the batch they were first stocked in, so moving them between ponds never inflates the numbers. “Sent on” is the share of live fish moved out at the first sort.</p>
      </section>
    </div>
  );
}

function Row({ r, median }: { r: ScoreRow; median: number | null }) {
  const diff = r.readyToJudge && r.weightAtAgeG !== null && median !== null ? ((r.weightAtAgeG - median) / median) * 100 : null;
  return (
    <tr className={r.readyToJudge ? '' : 'text-slate-500'}>
      <td>
        <Link href={`/batches/${r.id}`} className="font-medium text-teal-700 hover:underline">{r.label}</Link>
        <div className="text-xs text-slate-500">{r.site} · Pond {r.pond} · {r.stage === 'NURSERY' ? 'Nursery' : 'Grow-out'}{r.status === 'CLOSED' || r.status === 'ARCHIVED' ? ' · Closed' : ''}</div>
      </td>
      <td className="tabular-nums">{r.ageDays} d<div className="text-xs text-slate-400">{r.ageBasis === 'HATCH' ? 'from hatch' : 'from stocking'}</div></td>
      <td className="text-right tabular-nums">{n0(r.stocked)}</td>
      <td className="text-right tabular-nums">{n0(r.survivors)}</td>
      <td className="text-right tabular-nums">{pct(r.survivalPct)}{r.estimatedLoss > 0 && <div className="text-xs text-amber-700">estimated</div>}</td>
      <td className="text-right tabular-nums">{g(r.weightAtAgeG)}{diff !== null && <div className={`text-xs ${diff >= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>{diff >= 0 ? '+' : ''}{diff.toFixed(0)}% vs median</div>}</td>
      <td className="text-right tabular-nums">{g(r.weightNowG)}</td>
      <td className="text-right tabular-nums">{r.sgrPct === null ? '—' : `${r.sgrPct.toFixed(1)}%`}</td>
      <td className="text-right tabular-nums">{r.sentOn > 0 ? <>{n0(r.sentOn)}<div className="text-xs text-slate-400">{pct(r.sentOnShare)}{r.sentOnAvgG !== null && ` · ${g(r.sentOnAvgG)}`}</div></> : '—'}</td>
      <td className="text-xs max-w-[220px]">
        {!r.readyToJudge && <div className="font-medium text-slate-600">Not ranked</div>}
        {r.flags.map(f => <div key={f.code} className="text-amber-700">{f.text}</div>)}
        {r.flags.length === 0 && r.readyToJudge && <span className="text-emerald-700">Complete</span>}
      </td>
    </tr>
  );
}
