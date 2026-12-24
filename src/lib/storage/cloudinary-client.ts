import type { UploadSignature } from './cloudinary';

/** Cloudinary only signs the parameters it knows, so the size limit is enforced here instead of in the signature. */
export const MAX_UPLOAD_BYTES = 5_000_000;

export async function uploadToCloudinary(blob: Blob): Promise<string> {
  if (blob.size > MAX_UPLOAD_BYTES) throw new Error('The photo is larger than 5 MB. Choose a smaller one.');
  const sigRes = await fetch('/api/uploads/sign', { method: 'POST' });
  if (!sigRes.ok) {
    const body = (await sigRes.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Could not get an upload signature (${sigRes.status})`);
  }
  const sig = (await sigRes.json()) as UploadSignature;

  const form = new FormData();
  form.append('file', blob);
  form.append('api_key', sig.apiKey);
  form.append('timestamp', sig.timestamp);
  form.append('signature', sig.signature);
  form.append('folder', sig.folder);
  form.append('allowed_formats', sig.allowed_formats);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`, {
    method: 'POST', body: form,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? `Upload failed (${res.status})`);
  }
  return ((await res.json()) as { secure_url: string }).secure_url;
}
