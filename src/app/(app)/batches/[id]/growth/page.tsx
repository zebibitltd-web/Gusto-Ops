import { GrowthForm } from '@/app/components/forms/GrowthForm';
import { prisma } from '@/lib/prisma';
import { daysBetween, todayFarm } from '@/lib/utils/date';
import { BackButton } from '@/app/components/ui/BackButton';
import { getBatchBaseline } from '@/lib/automation/baseline';

export default async function GrowthPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await prisma.batch.findUnique({ where: { id } });
  const currentDay = b ? daysBetween(b.stockingDate, todayFarm()) + 1 : 1;
  const open = b && (b.status === 'ACTIVE' || b.status === 'HARVESTING');
  const [harvest, baseline] = open
    ? await Promise.all([prisma.harvestEvent.aggregate({ where: { batchId: id }, _sum: { fishCount: true, harvestMortalityCount: true } }), getBatchBaseline(id)])
    : [null, null];
  const accountedFor = b && harvest ? Math.max(0, b.fingerlingsStocked - b.fishTransferredOut - (harvest._sum.fishCount ?? 0) - (harvest._sum.harvestMortalityCount ?? 0)) : null;
  return (
    <div className="space-y-4 max-w-md animate-fade-in">
      <BackButton href={`/batches/${id}`} label="Batch" />
      <div className="page-header">
        <h1 className="page-title">Growth check</h1>
      </div>
      <GrowthForm batchId={id} defaultDay={currentDay} stage={b?.stage ?? 'GROW_OUT'} fishAccountedFor={accountedFor} recordedAlive={baseline?.survivors ?? null} />
    </div>
  );
}
