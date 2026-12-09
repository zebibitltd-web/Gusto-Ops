'use client';
import { useRouter, useSearchParams } from 'next/navigation';

export function SiteFilter({ sites }: { sites: { id: string, name: string }[] }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentSite = searchParams.get('site') || 'all';

  function handleChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const val = e.target.value;
    if (val === 'all') {
      router.push(window.location.pathname);
    } else {
      router.push(`${window.location.pathname}?site=${val}`);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <label className="text-sm font-medium text-slate-600 hidden sm:block">Filter by Site:</label>
      <select value={currentSite} onChange={handleChange} className="input py-1.5 px-3 text-sm font-medium bg-white min-w-[150px]">
        <option value="all">All Sites (Farm-wide)</option>
        {sites.map(s => (
          <option key={s.id} value={s.id}>{s.name}</option>
        ))}
      </select>
    </div>
  );
}
