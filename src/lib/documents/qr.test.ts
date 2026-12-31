import { describe, it, expect } from 'vitest';
import { qrMatrix } from './qr';

describe('qrMatrix', () => {
  it('is square with the three finder squares in place', () => {
    const m = qrMatrix('https://ops.example.com/verify/cmabc123def456.AbCdEfGhIjKlMnOpQrStUv12');
    const n = m.length;
    expect(n).toBeGreaterThanOrEqual(29);
    expect(m.every(r => r.length === n)).toBe(true);
    for (const [r, c] of [[0, 0], [0, n - 7], [n - 7, 0]]) { expect(m[r][c]).toBe(true); expect(m[r + 3][c + 3]).toBe(true); expect(m[r + 1][c + 1]).toBe(false); }
  });
  it('different text gives a different code', () => { expect(JSON.stringify(qrMatrix('a'))).not.toBe(JSON.stringify(qrMatrix('b'))); });
});
