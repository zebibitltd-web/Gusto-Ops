/**
 * A check-in made offline is sent later, so the device's own time is used for it. A device clock can be wrong,
 * so the time is accepted only when it is not in the future and not older than 36 hours; otherwise the server's time is used.
 */
export function clampDeviceTime(at: string | null | undefined, now: Date = new Date()): Date {
  if (!at) return now;
  const t = new Date(at);
  if (Number.isNaN(t.getTime())) return now;
  const age = now.getTime() - t.getTime();
  if (age < -2 * 60_000 || age > 36 * 3_600_000) return now;
  return t;
}
