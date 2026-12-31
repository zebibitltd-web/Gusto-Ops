import { describe, it, expect } from 'vitest';
import { paymentDateProblem as p } from './payment-date';

describe('paymentDateProblem', () => {
  const today = '2026-12-31';
  it('accepts today, yesterday, tomorrow (time-zone slack) and last year', () => {
    for (const d of ['2026-12-31', '2026-12-30', '2027-01-01', '2025-06-01']) expect(p(d, today)).toBeNull();
  });
  it('rejects a typo year, a far future date, impossible dates and junk', () => {
    expect(p('2062-12-31', today)).toMatch(/future/);
    expect(p('2027-01-02', today)).toMatch(/future/);
    expect(p('2002-12-31', today)).toMatch(/3 years/);
    for (const d of ['2026-02-31', '2026-13-01', '', 'tomorrow', '31/12/2026']) expect(p(d, today)).toMatch(/valid date/);
  });
});
