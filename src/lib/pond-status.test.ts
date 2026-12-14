import { describe, it, expect } from 'vitest';
import { pondDisplayStatus } from './pond-status';

const now = new Date('2026-12-13T00:00:00Z');
describe('pondDisplayStatus', () => {
  it('a pond with an active batch is occupied, whatever its stored status', () => {
    expect(pondDisplayStatus({ status: 'RESTING', restingUntil: new Date('2027-01-01') }, 1, now)).toBe('OCCUPIED');
  });
  it('a pond with no batch and a stored status of ACTIVE reads Empty', () => {
    expect(pondDisplayStatus({ status: 'ACTIVE', restingUntil: null }, 0, now)).toBe('EMPTY');
  });
  it('resting only while the resting period is still running', () => {
    expect(pondDisplayStatus({ status: 'RESTING', restingUntil: new Date('2026-12-23') }, 0, now)).toBe('RESTING');
    expect(pondDisplayStatus({ status: 'RESTING', restingUntil: new Date('2026-12-01') }, 0, now)).toBe('EMPTY');
    expect(pondDisplayStatus({ status: 'RESTING', restingUntil: null }, 0, now)).toBe('EMPTY');
  });
});
