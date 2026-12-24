import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { daysBetween, todayFarm } from '@/lib/utils/date';
import { BackButton } from '@/app/components/ui/BackButton';

export default async function LineagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const batch = await prisma.batch.findUnique({
    where: { id },
    include: {
      pond: true,
      checks: { orderBy: { dayNumber: 'desc' }, take: 1 },
      onboarding: true,
      parentBatch: { include: { pond: true, checks: { orderBy: { dayNumber: 'desc' }, take: 1 } } },
      children: { include: { pond: true, checks: { orderBy: { dayNumber: 'desc' }, take: 1 } } },
    }
  });

  if (!batch || !scope.siteIds.includes(batch.pond.siteId)) notFound();

  const currentAge = daysBetween(batch.stockingDate, todayFarm());
  const currentWt = batch.checks[0]?.meanWeightG ?? batch.onboarding?.actualMeanWeightG ?? batch.avgStartWeightG;

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <BackButton href={`/batches/${id}`} label="Batch" />
      <div className="page-header">
        <div>
          <h1 className="page-title">Batch Lineage & Tracking</h1>
          <p className="page-subtitle">Tracking Pond {batch.pond.code} through sorting and transfers</p>
        </div>
        <Link href={`/batches/${batch.id}`} className="btn-secondary">Back to Batch</Link>
      </div>

      <div className="space-y-4 relative before:absolute before:inset-0 before:ml-5 before:-translate-x-px md:before:mx-auto md:before:translate-x-0 before:h-full before:w-0.5 before:bg-gradient-to-b before:from-transparent before:via-slate-300 before:to-transparent">
        
        {batch.parentBatch && (
          <div className="relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse group is-active">
            <div className="flex items-center justify-center w-10 h-10 rounded-full border border-white bg-slate-200 text-slate-500 shadow shrink-0 md:order-1 md:group-odd:-translate-x-1/2 md:group-even:translate-x-1/2">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" /></svg>
            </div>
            <div className="w-[calc(100%-4rem)] md:w-[calc(50%-2.5rem)] p-4 rounded border border-slate-200 bg-white shadow">
              <div className="text-xs font-bold text-slate-500 mb-1">Source Batch (Parent)</div>
              <h3 className="font-semibold text-slate-900">Pond {batch.parentBatch.pond.code}</h3>
              <p className="text-sm text-slate-600">Age: {daysBetween(batch.parentBatch.stockingDate, todayFarm())} days</p>
              <p className="text-sm text-slate-600">Weight: {batch.parentBatch.checks[0]?.meanWeightG || batch.parentBatch.avgStartWeightG}g</p>
              <Link href={`/batches/${batch.parentBatch.id}`} className="text-xs text-teal-600 hover:underline mt-2 block">View Parent</Link>
            </div>
          </div>
        )}

        <div className="relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse group is-active">
          <div className="flex items-center justify-center w-10 h-10 rounded-full border border-white bg-teal-500 text-white shadow shrink-0 md:order-1 md:group-odd:-translate-x-1/2 md:group-even:translate-x-1/2">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
          </div>
          <div className="w-[calc(100%-4rem)] md:w-[calc(50%-2.5rem)] p-4 rounded border border-teal-200 bg-teal-50 shadow">
            <div className="text-xs font-bold text-teal-600 mb-1">Current Batch</div>
            <h3 className="font-semibold text-teal-900">Pond {batch.pond.code}</h3>
            <p className="text-sm text-teal-800">Age: {currentAge} days</p>
            <p className="text-sm text-teal-800 font-medium">Weight: {currentWt.toFixed(0)}g</p>
            <p className="text-sm text-teal-800">Stock: {batch.fingerlingsStocked} fish</p>
          </div>
        </div>

        {batch.children.map(child => (
          <div key={child.id} className="relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse group is-active">
            <div className="flex items-center justify-center w-10 h-10 rounded-full border border-white bg-sky-200 text-sky-700 shadow shrink-0 md:order-1 md:group-odd:-translate-x-1/2 md:group-even:translate-x-1/2">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" /></svg>
            </div>
            <div className="w-[calc(100%-4rem)] md:w-[calc(50%-2.5rem)] p-4 rounded border border-slate-200 bg-white shadow">
              <div className="text-xs font-bold text-slate-500 mb-1">Sorted / Transfer Out (Child)</div>
              <h3 className="font-semibold text-slate-900">Pond {child.pond.code}</h3>
              <p className="text-sm text-slate-600">Age: {daysBetween(child.stockingDate, todayFarm())} days</p>
              <p className="text-sm text-slate-600">Weight: {child.checks[0]?.meanWeightG || child.avgStartWeightG}g</p>
              <p className="text-sm text-slate-600">Stock: {child.fingerlingsStocked} fish</p>
              <Link href={`/batches/${child.id}`} className="text-xs text-teal-600 hover:underline mt-2 block">View Child</Link>
            </div>
          </div>
        ))}

      </div>
    </div>
  );
}
