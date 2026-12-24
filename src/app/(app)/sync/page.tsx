import { SyncClient } from './SyncClient';
import { BackButton } from '@/app/components/ui/BackButton';
export default function SyncPage() {
  return (
    <div className="space-y-6 max-w-3xl mx-auto animate-fade-in">
      <BackButton href={"/profile"} label="Profile" />
      <div className="page-header"><div><h1 className="page-title">Sync Status</h1><p className="page-subtitle">View and manage your offline queue</p></div></div>
      <SyncClient />
    </div>
  );
}
