/** Grouping, filtering and selection helpers for a long checklist (ponds by site, batches...). */
export interface PickItem { id: string; label: string; group?: string; hint?: string; flag?: boolean }
export interface PickGroup { name: string; items: PickItem[] }

export function filterPickItems(items: PickItem[], query: string): PickItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  return items.filter(i => { const t = `${i.group ?? ''} ${i.label} ${i.hint ?? ''}`.toLowerCase(); return words.every(w => t.includes(w)); });
}

/** Groups keep the order of first appearance; items without a group share one unnamed group. */
export function groupPickItems(items: PickItem[]): PickGroup[] {
  const map = new Map<string, PickItem[]>();
  for (const i of items) { const k = i.group ?? ''; (map.get(k) ?? map.set(k, []).get(k)!).push(i); }
  return [...map.entries()].map(([name, its]) => ({ name, items: its }));
}

/** Add or remove a set of ids from the selection, keeping the existing order and no duplicates. */
export function setSelected(selected: string[], ids: string[], on: boolean): string[] {
  if (on) { const have = new Set(selected); return [...selected, ...ids.filter(i => !have.has(i))]; }
  const drop = new Set(ids);
  return selected.filter(i => !drop.has(i));
}
