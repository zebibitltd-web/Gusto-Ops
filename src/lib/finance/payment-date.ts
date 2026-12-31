/** A payment date must be a real calendar day, not in the future (one day of slack for time zones) and not absurdly old. */
export function paymentDateProblem(dateKey: string, todayKey: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return 'Enter the payment date as a valid date.';
  const t = Date.parse(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== dateKey) return 'Enter the payment date as a valid date.';
  const today = Date.parse(`${todayKey}T00:00:00Z`);
  if (t > today + 86_400_000) return 'The payment date is in the future. Check the date.';
  if (t < today - 3 * 366 * 86_400_000) return 'The payment date is more than 3 years ago. Check the year.';
  return null;
}
