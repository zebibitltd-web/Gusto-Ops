import { HarvestForm } from '@/app/components/forms/HarvestForm';
import { BackButton } from '@/app/components/ui/BackButton';

export default async function HarvestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="space-y-4 max-w-2xl animate-fade-in">
      <BackButton href={`/batches/${id}`} label="Batch" />
      <div className="page-header">
        <h1 className="page-title">Record harvest</h1>
      </div>
      <HarvestForm batchId={id} />
    </div>
  );
}
