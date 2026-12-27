/** Search, filter, sort and "show more" for long lists, as pure functions so they can be tested. */
export interface ListViewOpts<T> {
  query: string;
  /** Text that the search box matches against (case-insensitive, every word must appear). */
  text: (item: T) => string;
  filter?: (item: T) => boolean;
  sort?: (a: T, b: T) => number;
  limit: number;
}
export interface ListViewResult<T> { rows: T[]; matched: number; total: number; hasMore: boolean; remaining: number }

export function applyListView<T>(items: T[], o: ListViewOpts<T>): ListViewResult<T> {
  const words = o.query.toLowerCase().split(/\s+/).filter(Boolean);
  let list = items;
  if (o.filter) list = list.filter(o.filter);
  if (words.length) list = list.filter(i => { const t = o.text(i).toLowerCase(); return words.every(w => t.includes(w)); });
  if (o.sort) list = [...list].sort(o.sort);
  const rows = list.slice(0, Math.max(0, o.limit));
  return { rows, matched: list.length, total: items.length, hasMore: list.length > rows.length, remaining: Math.max(0, list.length - rows.length) };
}
