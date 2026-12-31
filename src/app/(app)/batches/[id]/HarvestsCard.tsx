import { CorrectHarvestWeight } from '@/app/components/CorrectHarvestWeight';

export interface HarvestRow { id: string; date: string; type: string; method: string | null; fishCount: number; liveWeightKg: number; avgWeightG: number; sold: number }

/** Every harvest on the batch, with the weight correction for Manager/Owner. */
export function HarvestsCard({ rows, canEdit }: { rows: HarvestRow[]; canEdit: boolean }) {
  if (rows.length === 0) return null;
  return (
    <section className="card p-5">
      <h2 className="font-semibold text-slate-900 mb-3">Harvests</h2>
      <div className="overflow-x-auto w-full"><table className="data-table">
        <thead><tr><th>Date</th><th>Type</th><th className="text-right">Fish</th><th className="text-right">Weight</th><th className="text-right">Avg</th><th className="text-right">Invoiced</th>{canEdit && <th></th>}</tr></thead>
        <tbody>
          {rows.map(h => (
            <tr key={h.id}>
              <td className="whitespace-nowrap">{h.date}</td>
              <td className="capitalize">{h.type.toLowerCase()}{h.method ? ` · ${h.method}` : ''}</td>
              <td className="text-right">{h.fishCount.toLocaleString('en-US')}</td>
              <td className="text-right font-medium">{h.liveWeightKg.toLocaleString('en-US')} kg</td>
              <td className="text-right text-slate-500">{Math.round(h.avgWeightG).toLocaleString('en-US')} g</td>
              <td className="text-right text-slate-500">{h.sold.toLocaleString('en-US')} kg</td>
              {canEdit && <td className="text-right"><CorrectHarvestWeight harvestId={h.id} liveWeightKg={h.liveWeightKg} fishCount={h.fishCount} label="Correct" /></td>}
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}
