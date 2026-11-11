import { LogForm } from '@/app/components/forms/LogForm';

export default async function LogPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="space-y-4 max-w-md animate-fade-in">
      <div className="page-header">
        <h1 className="page-title">Daily log</h1>
      </div>
      <LogForm batchId={id} />
    </div>
  );
}
