import { NextResponse } from 'next/server';
import { getSessionScope } from '@/lib/sites';
import { signUpload } from '@/lib/storage/cloudinary';
import { rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';

export async function POST() {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
    return NextResponse.json({ error: 'Image storage is not configured (CLOUDINARY_* variables missing on the server).' }, { status: 503 });
  }

  const { ok, remaining } = await rateLimit(`sign:${scope.userId}`, 20, 60_000);
  if (!ok) return NextResponse.json({ error: 'too many requests' }, { status: 429 });

  return NextResponse.json(signUpload('gusto'), {
    headers: { 'X-RateLimit-Remaining': String(remaining) },
  });
}
