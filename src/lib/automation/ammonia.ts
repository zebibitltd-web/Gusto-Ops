/**
 * Un-ionised ammonia (NH3-N) from total ammonia nitrogen (TAN), pH and temperature
 * (Emerson et al. 1975). FAO's guideline for African catfish is about 0.1 mg/L NH3-N (tolerance up to ~1).
 */
export function unionizedFraction(ph: number, tempC: number): number {
  const pKa = 0.09018 + 2729.92 / (tempC + 273.15);
  return 1 / (1 + Math.pow(10, pKa - ph));
}

export function unionizedAmmonia(tanMgL: number, ph: number, tempC: number): number {
  return tanMgL * unionizedFraction(ph, tempC);
}

export const NH3_WARN = 0.05;
export const NH3_CRITICAL = 0.1;
