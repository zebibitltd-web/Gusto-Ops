import { describe, it, expect } from 'vitest';
import { shouldReport, formatErrorAlert, makeThrottle, errorKey } from './error-report';

describe('error report', () => {
  it('ignores not-found, redirects and dropped connections', () => {
    expect(shouldReport('NEXT_NOT_FOUND')).toBe(false);
    expect(shouldReport('x', 'NEXT_REDIRECT;replace')).toBe(false);
    expect(shouldReport('read ECONNRESET')).toBe(false);
    expect(shouldReport('Cannot read properties of undefined')).toBe(true);
  });
  it('hides database urls and tokens and keeps it short', () => {
    const r = formatErrorAlert({ message: 'connect postgresql://user:pw@host/db failed Bearer abc123' + 'x'.repeat(900), path: '/sales', method: 'GET' });
    expect(r.text).not.toMatch(/pw@host|abc123/);
    expect(r.text.length).toBeLessThan(700);
    expect(r.text).toMatch(/GET \/sales/);
  });
  it('throttles the same error but not a different one', () => {
    const t = makeThrottle(60_000);
    const a = errorKey({ message: 'boom', path: '/a', method: 'GET' });
    expect(t(a, 0)).toBe(true); expect(t(a, 1000)).toBe(false); expect(t(a, 61_000)).toBe(true);
    expect(t(errorKey({ message: 'other', path: '/a', method: 'GET' }), 1000)).toBe(true);
  });
});
