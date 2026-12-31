import { describe, it, expect } from 'vitest';
import { makeVerifyCode, readVerifyCode } from './verify-code';

describe('verify code', () => {
  it('round-trips', () => { expect(readVerifyCode(makeVerifyCode('sale123', 's3cret')!, 's3cret')).toBe('sale123'); });
  it('rejects another invoice id, a changed signature, another secret, and junk', () => {
    const c = makeVerifyCode('sale123', 's3cret')!;
    expect(readVerifyCode(c.replace('sale123', 'sale124'), 's3cret')).toBeNull();
    expect(readVerifyCode(c.slice(0, -1) + (c.endsWith('a') ? 'b' : 'a'), 's3cret')).toBeNull();
    expect(readVerifyCode(c, 'other')).toBeNull();
    for (const j of ['', 'x', '.', 'sale123.', '.abc', 'a'.repeat(200)]) expect(readVerifyCode(j, 's3cret')).toBeNull();
  });
  it('without a secret nothing is issued or accepted', () => { expect(makeVerifyCode('s', '')).toBeNull(); expect(readVerifyCode('s.x', '')).toBeNull(); });
});
