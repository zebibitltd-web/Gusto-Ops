import { describe, it, expect } from 'vitest';
import { isWeakPin } from './pin-rules';

describe('isWeakPin', () => {
  it('rejects repeated and sequential PINs', () => {
    for (const p of ['0000', '1111', '1234', '4321', '123456']) expect(isWeakPin(p)).toBe(true);
  });
  it('accepts ordinary PINs', () => {
    for (const p of ['2580', '4071', '9183']) expect(isWeakPin(p)).toBe(false);
  });
});
