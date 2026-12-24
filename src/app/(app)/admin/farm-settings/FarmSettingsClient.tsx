'use client';
import { useState } from 'react';
import { updateFarm } from '@/app/actions/farm-settings';
import { uploadToCloudinary } from '@/lib/storage/cloudinary-client';
import { compressImage } from '@/lib/utils/image';
import { useRouter } from 'next/navigation';

export function FarmSettingsClient({ farm }: { farm: any }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: farm.name, location: farm.location || '', logoUrl: farm.logoUrl || '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  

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

  return (
    <div className="space-y-6">
      <form onSubmit={handleUpdate} className="card p-6 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 border-b border-slate-100 pb-3">Farm Identity</h2>
        
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-xl bg-slate-100 flex items-center justify-center overflow-hidden border border-slate-200">
            {form.logoUrl ? <img src={form.logoUrl} alt="Logo" className="w-full h-full object-cover" /> : <span className="text-slate-500 text-xs">No Logo</span>}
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

      <div className="card p-6 space-y-2">
        <h2 className="text-lg font-semibold text-slate-900">Starting over</h2>
        <p className="text-sm text-slate-600">
          There is no reset button: a wipe cannot be undone and it would erase the audit trail. Batches, ponds and buyers you no longer
          need can be closed, archived or deactivated, and their history stays in your reports. To clear the whole farm, ask for a
          database reset from a backup point; it is done outside the app so it can be checked first.
        </p>
      </div>
    </div>
  );
}
