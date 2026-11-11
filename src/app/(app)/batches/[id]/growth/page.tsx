import { GrowthForm } from '@/app/components/forms/GrowthForm';
import { prisma } from '@/lib/prisma';
import { daysBetween } from '@/lib/utils/date';

const SCHEDULED = [14, 28, 42, 56, 70, 84, 98, 112, 126, 133];

export default async function GrowthPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await prisma.batch.findUnique({ where: { id } });
  const currentDay = b ? daysBetween(b.stockingDate, new Date()) + 1 : 1;
  const suggestedDay = SCHEDULED.find(d => d >= currentDay) ?? currentDay;
  return (
    <div className="space-y-4 max-w-md animate-fade-in">
      <div className="page-header">
        <h1 className="page-title">Growth check</h1>
      </div>
      <GrowthForm batchId={id} defaultDay={suggestedDay} />
    </div>
  );
}
