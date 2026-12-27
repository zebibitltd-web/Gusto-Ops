import { describe, it, expect } from 'vitest';
import { applyListView } from './list-view';

const items = Array.from({ length: 60 }, (_, i) => ({ id: i, name: i % 2 ? `Ikeja Retail ${i}` : `Lekki Hotel ${i}`, owes: i % 5 === 0 ? 100 + i : 0 }));
const base = { query: '', text: (x: typeof items[number]) => x.name, limit: 25 };

describe('applyListView', () => {
  it('shows the first page and reports how many are left', () => {
    const r = applyListView(items, base);
    expect(r.rows).toHaveLength(25);
    expect(r).toMatchObject({ matched: 60, total: 60, hasMore: true, remaining: 35 });
  });
  it('shows everything when the limit covers the list', () => {
    const r = applyListView(items, { ...base, limit: 100 });
    expect(r).toMatchObject({ hasMore: false, remaining: 0 });
    expect(r.rows).toHaveLength(60);
  });
  it('searches case-insensitively and needs every word', () => {
    expect(applyListView(items, { ...base, query: 'IKEJA' }).matched).toBe(30);
    expect(applyListView(items, { ...base, query: 'ikeja 11' }).rows.map(r => r.id)).toEqual([11]);
    expect(applyListView(items, { ...base, query: 'nothing here' }).matched).toBe(0);
  });
  it('filters before searching and counts matches, not the whole list', () => {
    const r = applyListView(items, { ...base, filter: i => i.owes > 0, query: 'lekki' });
    expect(r.rows.every(x => x.owes > 0 && x.name.startsWith('Lekki'))).toBe(true);
    expect(r.total).toBe(60);
    expect(r.matched).toBe(r.rows.length);
  });
  it('sorts the full list before cutting the page, without changing the input', () => {
    const before = items.map(i => i.id);
    const r = applyListView(items, { ...base, limit: 3, sort: (a, b) => b.owes - a.owes });
    expect(r.rows.map(x => x.id)).toEqual([55, 50, 45]);
    expect(items.map(i => i.id)).toEqual(before);
  });
  it('ignores extra spaces in the search', () => {
    expect(applyListView(items, { ...base, query: '   lekki   hotel  ' }).matched).toBe(30);
  });
});
