import { redirect } from 'next/navigation';
import { getSessionScope } from '@/lib/sites';
import { BackButton } from '@/app/components/ui/BackButton';
import { watDateKey } from '@/lib/utils/date';
import { ExportsClient } from './ExportsClient';

export default async function ExportsPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');
  return (
    <div className="space-y-6 animate-fade-in">
      <BackButton href="/dashboard" label="Dashboard" />
      <div className="page-header"><div><h1 className="page-title">Exports for your accountant</h1><p className="page-sub">Spreadsheet files (CSV) that open in Excel or Google Sheets.</p></div></div>
      <ExportsClient today={watDateKey()} />
      <p className="text-xs text-slate-500">Only Managers and the Owner can export. Every export is recorded in the audit log.</p>
    </div>
  );
}
