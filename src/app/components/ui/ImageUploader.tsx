'use client';
import { useState } from 'react';
import { compressImage } from '@/lib/utils/image';
import { uploadToCloudinary } from '@/lib/storage/cloudinary-client';

export function ImageUploader({ 
  onUploaded, 
  label = "Upload Photo", 
  currentUrl 
}: { 
  onUploaded: (url: string) => void; 
  label?: string; 
  currentUrl?: string 
}) {
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string | null>(currentUrl || null);
  const [error, setError] = useState('');

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    setUploading(true); setError('');
    try {
      const compressed = await compressImage(file);
      const url = await uploadToCloudinary(compressed);
      setPreview(url);
      onUploaded(url);
    } catch (err) {
      setError('Failed to upload image');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-2">
      <label className="label">{label}</label>
      {preview ? (
        <div className="relative w-full max-h-48 rounded-xl overflow-hidden border border-slate-200">
          <img src={preview} alt="Upload" className="w-full h-full object-cover" />
          <button type="button" onClick={() => { setPreview(null); onUploaded(''); }} className="absolute top-2 right-2 bg-white/90 text-rose-600 p-1.5 rounded-lg shadow-sm text-xs font-medium hover:bg-white">Remove</button>
        </div>
      ) : (
        <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer transition-colors">
          <div className="flex flex-col items-center justify-center pt-5 pb-6 text-slate-500">
            {uploading ? (
              <span className="text-sm font-medium animate-pulse">Uploading…</span>
            ) : (
              <>
                <svg className="w-8 h-8 mb-2 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
                <p className="text-sm"><span className="font-semibold text-teal-600">Click to upload</span> or take photo</p>
              </>
            )}
          </div>
          <input type="file" accept="image/*" capture="environment" onChange={handleFile} className="hidden" disabled={uploading} />
        </label>
      )}
      {error && <p className="text-xs text-rose-600">{error}</p>}
    </div>
  );
}
