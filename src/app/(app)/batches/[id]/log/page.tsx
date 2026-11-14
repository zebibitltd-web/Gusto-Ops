import { LogForm } from '@/app/components/forms/LogForm';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';

export default async function LogPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  const feeds = await prisma.feedProduct.findMany({ where: { farmId: scope.farmId }, orderBy: { name: 'asc' } });
  return (
    <div className="space-y-4 max-w-md animate-fade-in">
      <div className="page-header"><h1 className="page-title">Daily log</h1></div>
      <LogForm batchId={id} feeds={feeds} />
    </div>
  );
}
