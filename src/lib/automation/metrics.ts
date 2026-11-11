export function sgr(startG: number, endG: number, days: number): number {
  if (startG <= 0 || endG <= 0 || days <= 0) return 0;
  return (100 * (Math.log(endG) - Math.log(startG))) / days;
}
export function fcr(feedKg: number, gainKg: number): number {
  return gainKg > 0 ? feedKg / gainKg : Infinity;
}
export function biomassKg(survivors: number, meanWeightG: number): number {
  return (survivors * meanWeightG) / 1000;
}
