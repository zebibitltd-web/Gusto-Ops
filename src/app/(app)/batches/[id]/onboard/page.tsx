import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import { daysBetween, todayFarm } from '@/lib/utils/date';
import { OnboardForm } from '@/app/components/forms/OnboardForm';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function OnboardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user) redirect('/login');

  const b = await prisma.batch.findUnique({
    where: { id },
    include: { pond: { include: { site: true } }, onboarding: true },
  });
  if (!b || b.pond.site.farmId !== session.user.farmId) notFound();
  if (b.onboarding) redirect(`/batches/${id}`);

  const day = daysBetween(b.stockingDate, todayFarm()) + 1;
  return (
    <div className="space-y-4 max-w-md animate-fade-in">
      <BackButton href={`/batches/${id}`} label="Batch" />
      <div className="page-header">
        <h1 className="page-title">Onboard batch — Day {day}</h1>
      </div>
      <div className="card p-6">
        <OnboardForm batchId={b.id} dayNumber={day} />
      </div>
    </div>
  );
}
