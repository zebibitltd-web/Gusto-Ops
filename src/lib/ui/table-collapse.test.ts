import { describe, it, expect } from 'vitest';
import { summaryColumns } from './table-collapse';

describe('summaryColumns', () => {
  it('shows short rows in full', () => {
    expect(summaryColumns([false, false, false, false], 4)).toBeNull();
    expect(summaryColumns([], 2)).toBeNull();
  });
  it('keeps the first three columns when none are marked', () => {
    expect([...summaryColumns([false, false, false, false, false], 5)!]).toEqual([0, 1, 2]);
  });
  it('keeps the marked columns when there are some', () => {
    expect([...summaryColumns([true, false, false, false, true, false, true, false], 8)!]).toEqual([0, 4, 6]);
  });
  it('ignores a mark past the end of the row', () => {
    expect([...summaryColumns([true, false, false, false, false, true], 5)!]).toEqual([0]);
  });
});
