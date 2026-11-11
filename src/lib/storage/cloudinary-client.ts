import type { UploadSignature } from './cloudinary';

export async function uploadToCloudinary(blob: Blob): Promise<string> {
  const sigRes = await fetch('/api/uploads/sign', { method: 'POST' });
  if (!sigRes.ok) throw new Error(`sign ${sigRes.status}`);
  const sig = (await sigRes.json()) as UploadSignature;

  const form = new FormData();
  form.append('file', blob);
  form.append('api_key', sig.apiKey);
  form.append('timestamp', sig.timestamp);
  form.append('signature', sig.signature);
  form.append('folder', sig.folder);
  form.append('allowed_formats', sig.allowed_formats);
  form.append('max_file_size', sig.max_file_size);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`, {
    method: 'POST', body: form,
  });
  if (!res.ok) throw new Error(`upload ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return ((await res.json()) as { secure_url: string }).secure_url;
}
