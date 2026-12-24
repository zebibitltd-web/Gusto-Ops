import { GrowthForm } from '@/app/components/forms/GrowthForm';
import { prisma } from '@/lib/prisma';
import { daysBetween, todayFarm } from '@/lib/utils/date';
import { BackButton } from '@/app/components/ui/BackButton';

export default async function GrowthPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await prisma.batch.findUnique({ where: { id } });
  const currentDay = b ? daysBetween(b.stockingDate, todayFarm()) + 1 : 1;
  return (
    <div className="space-y-4 max-w-md animate-fade-in">
      <BackButton href={`/batches/${id}`} label="Batch" />
      <div className="page-header">
        <h1 className="page-title">Growth check</h1>
      </div>
      <GrowthForm batchId={id} defaultDay={currentDay} stage={b?.stage ?? 'GROW_OUT'} />
    </div>
  );
}
