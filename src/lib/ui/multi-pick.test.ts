import { describe, it, expect } from 'vitest';
import { filterPickItems, groupPickItems, setSelected, type PickItem } from './multi-pick';

const items: PickItem[] = [
  { id: 'a', label: 'POND 001', group: 'GUSTO-001' }, { id: 'b', label: 'POND 002', group: 'GUSTO-001', flag: true },
  { id: 'c', label: 'POND 001', group: 'GUSTO-002' }, { id: 'd', label: 'POND 002', group: 'GUSTO-002' },
];
describe('multi-pick', () => {
  it('groups by site in order of first appearance', () => {
    const g = groupPickItems(items);
    expect(g.map(x => x.name)).toEqual(['GUSTO-001', 'GUSTO-002']);
    expect(g[1].items.map(i => i.id)).toEqual(['c', 'd']);
  });
  it('items without a group share one group', () => { expect(groupPickItems([{ id: 'x', label: 'x' }, { id: 'y', label: 'y' }])).toHaveLength(1); });
  it('search matches site and pond together', () => {
    expect(filterPickItems(items, 'gusto-002 pond 001').map(i => i.id)).toEqual(['c']);
    expect(filterPickItems(items, 'gusto-001 pond 002').map(i => i.id)).toEqual(['b']);
    expect(filterPickItems(items, '').length).toBe(4);
    expect(filterPickItems(items, 'zzz')).toEqual([]);
  });
  it('selects and clears a group without duplicates or losing others', () => {
    let s = setSelected([], ['a', 'b'], true);
    s = setSelected(s, ['b', 'c'], true);
    expect(s).toEqual(['a', 'b', 'c']);
    expect(setSelected(s, ['a', 'b'], false)).toEqual(['c']);
  });
});
