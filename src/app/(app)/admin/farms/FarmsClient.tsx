'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createSite, createPond, toggleSiteActive } from '@/app/actions/admin-farms';

interface Pond { id: string; code: string; lengthFt: number; widthFt: number; depthFt: number; batchCount: number; }
interface Site { id: string; code: string; name: string; address: string | null; active: boolean; userCount: number; ponds: Pond[]; }

export function FarmsClient({ sites }: { sites: Site[] }) {
  const router = useRouter();
  const [showSiteForm, setShowSiteForm] = useState(sites.length === 0);
  const [siteForm, setSiteForm] = useState({ code: '', name: '', address: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function saveSite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await createSite({
      code: siteForm.code, name: siteForm.name,
      address: siteForm.address || undefined,
    });
    setBusy(false);
    if (!res.ok) { setMsg(`Error: ${res.message}`); return; }
    setMsg('Site created.');
    setSiteForm({ code: '', name: '', address: '' });
    setShowSiteForm(false);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {msg && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800">{msg}</div>
      )}

      {showSiteForm ? (
        <form onSubmit={saveSite} className="card p-6 space-y-3">
          <h2 className="font-semibold text-slate-900">Add a new site</h2>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Site code</label>
              <input value={siteForm.code} onChange={e => setSiteForm({ ...siteForm, code: e.target.value.toUpperCase() })} className="input" required maxLength={20} placeholder="SITE-2" />
            </div>
            <div><label className="label">Site name</label>
              <input value={siteForm.name} onChange={e => setSiteForm({ ...siteForm, name: e.target.value })} className="input" required maxLength={120} />
            </div>
          </div>
          <div><label className="label">Address (optional)</label>
            <input value={siteForm.address} onChange={e => setSiteForm({ ...siteForm, address: e.target.value })} className="input" maxLength={200} />
          </div>
          <div className="flex gap-2">
            <button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Create site'}</button>
            {sites.length > 0 && <button type="button" className="btn-ghost" onClick={() => setShowSiteForm(false)}>Cancel</button>}
          </div>
        </form>
      ) : (
        <button className="btn" onClick={() => setShowSiteForm(true)}>+ Add site</button>
      )}

      {sites.map(site => <SiteCard key={site.id} site={site} onChanged={() => router.refresh()} />)}
    </div>
  );
}

function SiteCard({ site, onChanged }: { site: Site; onChanged: () => void }) {
  const [showPondForm, setShowPondForm] = useState(false);
  const [pondForm, setPondForm] = useState({ code: '', lengthFt: '17', widthFt: '7', depthFt: '2.5' });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function savePond(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await createPond({
      siteId: site.id, code: pondForm.code,
      lengthFt: Number(pondForm.lengthFt), widthFt: Number(pondForm.widthFt),
      depthFt: Number(pondForm.depthFt),
    });
    setBusy(false);
    if (!res.ok) { setMsg(`Error: ${res.message}`); return; }
    setMsg('Pond created.');
    setPondForm({ code: '', lengthFt: '17', widthFt: '7', depthFt: '2.5' });
    setShowPondForm(false);
    onChanged();
  }

  async function toggle() {
    await toggleSiteActive({ siteId: site.id, active: !site.active });
    onChanged();
  }

  return (
    <div className="card p-6 space-y-4">
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-900">{site.code}</span>
            <span className="text-slate-500">·</span>
            <span className="text-sm text-slate-700">{site.name}</span>
            {!site.active && <span className="badge-neutral">inactive</span>}
          </div>
          {site.address && <p className="text-xs text-slate-500 mt-1">{site.address}</p>}
          <p className="text-xs text-slate-400 mt-1">{site.ponds.length} pond{site.ponds.length !== 1 ? 's' : ''} · {site.userCount} user{site.userCount !== 1 ? 's' : ''}</p>
        </div>
        <button onClick={toggle} className="btn-ghost text-xs">{site.active ? 'Deactivate' : 'Activate'}</button>
      </div>

      {site.ponds.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          {site.ponds.map(p => (
            <div key={p.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-900 text-sm">{p.code}</span>
                <span className="text-xs text-slate-500">{p.batchCount} batch{p.batchCount !== 1 ? 'es' : ''}</span>
              </div>
              <p className="text-xs text-slate-500 mt-1">{p.lengthFt}×{p.widthFt}×{p.depthFt} ft</p>
            </div>
          ))}
        </div>
      )}

      {showPondForm ? (
        <form onSubmit={savePond} className="rounded-lg border border-slate-200 p-4 space-y-2">
          <div className="grid grid-cols-4 gap-2">
            <div><label className="label">Code</label><input value={pondForm.code} onChange={e => setPondForm({ ...pondForm, code: e.target.value.toUpperCase() })} className="input" required placeholder="P2" maxLength={20} /></div>
            <div><label className="label">Length ft</label><input type="number" step="0.1" value={pondForm.lengthFt} onChange={e => setPondForm({ ...pondForm, lengthFt: e.target.value })} className="input" required /></div>
            <div><label className="label">Width ft</label><input type="number" step="0.1" value={pondForm.widthFt} onChange={e => setPondForm({ ...pondForm, widthFt: e.target.value })} className="input" required /></div>
            <div><label className="label">Depth ft</label><input type="number" step="0.1" value={pondForm.depthFt} onChange={e => setPondForm({ ...pondForm, depthFt: e.target.value })} className="input" required /></div>
          </div>
          <div className="flex gap-2">
            <button className="btn-sm" disabled={busy}>Add pond</button>
            <button type="button" className="btn-ghost text-xs" onClick={() => setShowPondForm(false)}>Cancel</button>
          </div>
          {msg && <p className="text-xs text-rose-600">{msg}</p>}
        </form>
      ) : (
        <button className="btn-ghost text-xs" onClick={() => setShowPondForm(true)}>+ Add pond to {site.code}</button>
      )}
    </div>
  );
}
