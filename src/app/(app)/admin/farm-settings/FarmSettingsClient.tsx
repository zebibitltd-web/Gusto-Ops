'use client';
import { confirmAction, promptText, notify } from '@/lib/ui/dialogs';
import { useState } from 'react';
import { updateFarm, factoryResetFarm } from '@/app/actions/farm-settings';
import { uploadToCloudinary } from '@/lib/storage/cloudinary-client';
import { compressImage } from '@/lib/utils/image';
import { useRouter } from 'next/navigation';

export function FarmSettingsClient({ farm }: { farm: any }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: farm.name, location: farm.location || '', logoUrl: farm.logoUrl || '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  
  const [resetText, setResetText] = useState('');
  const [resetBusy, setResetBusy] = useState(false);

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
    e.target.value = '';
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setMsg('Failed: use a JPG, PNG or WebP image (SVG, GIF and HEIC are not supported).');
      return;
    }
    setBusy(true); setMsg('');
    try {
      // Phone photos are often over the 5 MB limit: shrink to a logo-sized PNG (keeps transparency) first.
      const small = await compressImage(file, 512, 0.9, 'image/png');
      const url = await uploadToCloudinary(small);
      setForm(f => ({ ...f, logoUrl: url }));
      setMsg('Logo uploaded. Click Save Changes to apply.');
    } catch (err) {
      setMsg(`Failed to upload logo: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleReset() {
    if (resetText !== 'FACTORY RESET') return;
    if (!await confirmAction('This permanently deletes all sites, ponds, batches, users and financials. Your Owner account and farm identity are kept. This cannot be undone.', { title: 'Factory reset', confirmLabel: 'Continue', danger: true })) return;
    const typed = await promptText('Type RESET to confirm.', { title: 'Factory reset', placeholder: 'RESET', confirmLabel: 'Reset farm' });
    if (typed !== 'RESET') { if (typed !== null) notify('Reset cancelled. The word did not match.', 'info'); return; }
    
    setResetBusy(true);
    const res = await factoryResetFarm(resetText);
    setResetBusy(false);
    if (res.ok) {
      notify('Farm reset. All operational data was removed.', 'success');
      window.location.href = '/dashboard';
    } else {
      notify(res.message);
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
        {msg && <p className={`text-sm ${msg.includes('saved') || msg.includes('uploaded') ? 'text-emerald-600' : 'text-rose-600'}`}>{msg}</p>}
      </form>

      {/* DANGER ZONE */}
      <div className="card p-6 border-rose-200 bg-rose-50/30">
        <h2 className="text-lg font-semibold text-rose-700 border-b border-rose-100 pb-3">Danger Zone: Factory Reset</h2>
        <div className="mt-3 space-y-2">
          <p className="text-sm text-rose-600">
            You are about to wipe all data for <strong>{farm.name}</strong>. 
            This will delete all Sites, Ponds, Batches, Sales, Expenses, and Staff accounts. 
            <strong>Your Owner account will remain active so you can start fresh.</strong>
          </p>
          <p className="text-xs text-rose-500">
            Resets the current farm only.
          </p>
        </div>
        
        <div className="mt-5 space-y-3">
          <label className="label text-rose-800">Type <strong>FACTORY RESET</strong> to confirm</label>
          <input value={resetText} onChange={e => setResetText(e.target.value)} className="input border-rose-300 focus:border-rose-500 focus:ring-rose-500/20 max-w-xs" placeholder="FACTORY RESET" />
          <button onClick={handleReset} disabled={resetText !== 'FACTORY RESET' || resetBusy} className="btn bg-rose-600 hover:bg-rose-700 text-white w-full md:w-auto mt-2">
            {resetBusy ? 'Wiping Data…' : 'Wipe All Farm Data'}
          </button>
        </div>
      </div>
    </div>
  );
}
