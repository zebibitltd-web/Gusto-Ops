export async function compressImage(file: File, maxWidth = 1920, quality = 0.8, type: 'image/jpeg' | 'image/png' = 'image/jpeg'): Promise<Blob> {
  if (typeof createImageBitmap === 'undefined') return file;
  try {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, maxWidth / img.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => {
      canvas.toBlob(b => b ? resolve(b) : reject(new Error('compress failed')), type, quality);
    });
  } catch {
    return file;
  }
}
