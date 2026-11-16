'use client';
import { useState } from 'react';
import { updateFarm, nukeFarm } from '@/app/actions/farm-settings';
import { uploadToCloudinary } from '@/lib/storage/cloudinary-client';
import { useRouter } from 'next/navigation';

export function FarmSettingsClient({ farm }: { farm: any }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: farm.name, location: farm.location || '', logoUrl: farm.logoUrl || '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  
  const [nukeText, setNukeText] = useState('');
  const [nukeBusy, setNukeBusy] = useState(false);

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await updateFarm(form);
    setBusy(false);
    if (res.ok) { setMsg('Settings saved successfully.'); router.refresh(); }
    else setMsg(res.message);
  }

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    setBusy(true);
    try {
      const url = await uploadToCloudinary(file);
      setForm({ ...form, logoUrl: url });
      setMsg('Logo uploaded. Click Save Changes to apply.');
    } catch (err) {
      setMsg('Failed to upload logo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleNuke() {
    if (nukeText !== 'NUKE FARM') return;
    if (!confirm('Are you absolutely sure? This will permanently delete ALL data including users, batches, and financials. This CANNOT be undone.')) return;
    
    setNukeBusy(true);
    const res = await nukeFarm(nukeText);
    setNukeBusy(false);
    if (res.ok) {
      window.location.href = '/login';
    } else {
      alert(res.message);
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleUpdate} className="card p-6 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 border-b border-slate-100 pb-3">Farm Identity</h2>
        
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-xl bg-slate-100 flex items-center justify-center overflow-hidden border border-slate-200">
            {form.logoUrl ? <img src={form.logoUrl} alt="Logo" className="w-full h-full object-cover" /> : <span className="text-slate-400 text-xs">No Logo</span>}
          </div>
          <div>
            <label className="label mb-0">Farm Logo</label>
            <input type="file" accept="image/*" onChange={handleLogoUpload} className="text-sm mt-1" disabled={busy} />
          </div>
        </div>

        <div>
          <label className="label">Farm Name</label>
          <input required value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input" />
        </div>
        <div>
          <label className="label">Location</label>
          <input value={form.location} onChange={e => setForm({...form, location: e.target.value})} className="input" />
        </div>

        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save Changes'}</button>
        {msg && <p className={`text-sm ${msg.includes('saved') ? 'text-emerald-600' : 'text-rose-600'}`}>{msg}</p>}
      </form>

      {/* DANGER ZONE */}
      <div className="card p-6 border-rose-200 bg-rose-50/30">
        <h2 className="text-lg font-semibold text-rose-700 border-b border-rose-100 pb-3">Danger Zone</h2>
        <p className="text-sm text-rose-600 mt-3">Once you delete a farm, there is no going back. This will permanently delete the farm, all sites, users, batches, and financial records.</p>
        
        <div className="mt-4 space-y-3">
          <label className="label text-rose-800">Type <strong>NUKE FARM</strong> to confirm</label>
          <input value={nukeText} onChange={e => setNukeText(e.target.value)} className="input border-rose-300 focus:border-rose-500 focus:ring-rose-500/20 max-w-xs" placeholder="NUKE FARM" />
          <button onClick={handleNuke} disabled={nukeText !== 'NUKE FARM' || nukeBusy} className="btn bg-rose-600 hover:bg-rose-700 text-white w-full md:w-auto mt-2">
            {nukeBusy ? 'Deleting…' : 'Delete Entire Farm'}
          </button>
        </div>
      </div>
    </div>
  );
}
