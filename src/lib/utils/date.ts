export function todayUTC(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}
export function daysBetween(a: Date, b: Date): number {
  const A = Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate());
  const B = Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate());
  return Math.floor((B - A) / 86_400_000);
}
export function watHour(date = new Date()): number {
  return (date.getUTCHours() + 1) % 24;
}
export function watDateKey(date = new Date()): string {
  return new Date(date.getTime() + 3_600_000).toISOString().slice(0, 10);
}
