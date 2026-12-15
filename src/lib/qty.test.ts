import { describe, it, expect } from 'vitest';
import { cleanQty, fmtQty } from './qty';

describe('cleanQty', () => {
  it('turns float residue into exactly zero', () => {
    expect(cleanQty(-1.7763568394002505e-15)).toBe(0);
    expect(cleanQty(24.9 - 13 - 11.9)).toBe(0);
  });
  it('rounds noise away without hiding real amounts', () => {
    expect(cleanQty(32.900000000000006)).toBe(32.9);
    expect(cleanQty(0.5)).toBe(0.5);
    expect(cleanQty(11.899999999999999)).toBe(11.9);
  });
  it('is safe for null, undefined and non-finite values', () => {
    expect(cleanQty(null)).toBe(0);
    expect(cleanQty(undefined)).toBe(0);
    expect(cleanQty(NaN)).toBe(0);
  });
});

describe('fmtQty', () => {
  it('never prints scientific notation', () => {
    expect(fmtQty(-1.7763568394002505e-15)).toBe('0');
    expect(fmtQty(1234.5)).toBe('1,234.5');
    expect(fmtQty(32.900000000000006)).toBe('32.9');
  });
});
