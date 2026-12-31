import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Signed link code printed as a QR on invoices: `<saleId>.<signature>`.
 * The signature is an HMAC of the sale id with AUTH_SECRET, so nobody can build a code for another invoice,
 * and no database column or migration is needed. Server-side only.
 */
const sign = (saleId: string, secret: string) => createHmac('sha256', secret).update(`verify:${saleId}`).digest('base64url').slice(0, 24);
const secretOf = () => process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || '';

export function makeVerifyCode(saleId: string, secret = secretOf()): string | null {
  return secret ? `${saleId}.${sign(saleId, secret)}` : null;
}

export function readVerifyCode(code: string, secret = secretOf()): string | null {
  if (!secret || typeof code !== 'string' || code.length > 120) return null;
  const i = code.lastIndexOf('.');
  if (i < 1) return null;
  const id = code.slice(0, i), sig = code.slice(i + 1);
  const want = Buffer.from(sign(id, secret)), got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? id : null;
}
