import crypto from 'crypto';

export interface UploadSignature {
  timestamp: string;
  signature: string;
  folder: string;
  allowed_formats: string;
  max_file_size: string;
  apiKey: string;
  cloudName: string;
}

export function signUpload(folder = 'gusto'): UploadSignature {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const allowed_formats = 'jpg,jpeg,png,webp';
  const max_file_size = '5000000';

  const toSign = [
    `allowed_formats=${allowed_formats}`,
    `folder=${folder}`,
    `max_file_size=${max_file_size}`,
    `timestamp=${timestamp}`,
  ].join('&');

  const signature = crypto.createHash('sha1').update(toSign + process.env.CLOUDINARY_API_SECRET).digest('hex');

  return {
    timestamp, signature, folder, allowed_formats, max_file_size,
    apiKey: process.env.CLOUDINARY_API_KEY!,
    cloudName: process.env.CLOUDINARY_CLOUD_NAME!,
  };
}
