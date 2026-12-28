import { describe, it, expect } from 'vitest';
import { stockingDensity } from './stocking';

describe('stockingDensity', () => {
  it('accepts 800 to 1,000 for grow-out, boundaries included', () => {
    for (const n of [800, 900, 1000]) expect(stockingDensity('GROW_OUT', n).status).toBe('OK');
  });
  it('warns under 800 and over 1,000 for grow-out', () => {
    expect(stockingDensity('GROW_OUT', 799).status).toBe('UNDER');
    expect(stockingDensity('GROW_OUT', 1001).status).toBe('OVER');
    expect(stockingDensity('GROW_OUT', 799).message).toMatch(/Understocked/);
    expect(stockingDensity('GROW_OUT', 1001).message).toMatch(/Overstocked/);
  });
  it('nursery recommends 5,000 and only warns above it', () => {
    expect(stockingDensity('NURSERY', 5000).status).toBe('OK');
    expect(stockingDensity('NURSERY', 2000).status).toBe('OK');
    expect(stockingDensity('NURSERY', 5001).status).toBe('OVER');
  });
  it('says nothing for an empty or invalid count', () => {
    expect(stockingDensity('GROW_OUT', 0).message).toBeNull();
    expect(stockingDensity('GROW_OUT', NaN).message).toBeNull();
  });
});
