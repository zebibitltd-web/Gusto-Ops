import { AlertType, Severity } from '@prisma/client';

export const PH_TAN_LIMITS: Record<string, number> = {
  '6.5': 57, '7.0': 18, '7.5': 5.8, '8.0': 1.9, '8.5': 0.7,
};
export const SAFE_TAN_WARNING = 1.0;
export const SAFE_DO = 3;

export interface AlertDraft {
  type: AlertType;
  severity: Severity;
  message: string;
  thresholdValue?: number;
  actualValue?: number;
}

export function evaluateWater(
  log: { ph?: number | null; tanMgL?: number | null; doMgL?: number | null },
  day: number, deaths?: number, survivors?: number,
): AlertDraft[] {
  const out: AlertDraft[] = [];
  const pH = log.ph;

  if (pH != null) {
    if (pH >= 8.0) {
      out.push({ type: 'PH_FLOW_INADEQUATE', severity: 'CRITICAL', message: `pH ${pH}: flow plan not even Day 1 — flush now.`, actualValue: pH });
    } else if (pH >= 7.5 && day > 42) {
      out.push({ type: 'PH_FLOW_INADEQUATE', severity: 'CRITICAL', message: `pH ${pH} after Day 42 — flow plan only valid to Day 42.`, actualValue: pH });
    } else if (pH >= 7.2 && day > 10) {
      out.push({ type: 'PH_FLOW_INADEQUATE', severity: 'WARNING', message: `pH ${pH} after Day 10 — flow plan only valid to Day 10.`, actualValue: pH });
    }

    if (log.tanMgL != null) {
      const key = (Math.round(pH * 2) / 2).toFixed(1);
      const limit = PH_TAN_LIMITS[key];
      if (limit != null && log.tanMgL >= limit) {
        out.push({ type: 'TAN_HIGH', severity: 'CRITICAL', message: `TAN ${log.tanMgL} ≥ ${limit} mg/L at pH ${pH} — flush + reduce feed.`, thresholdValue: limit, actualValue: log.tanMgL });
      } else if (log.tanMgL > SAFE_TAN_WARNING) {
        out.push({ type: 'TAN_HIGH', severity: 'WARNING', message: `TAN ${log.tanMgL} above ${SAFE_TAN_WARNING} mg/L.`, thresholdValue: SAFE_TAN_WARNING, actualValue: log.tanMgL });
      }
    }
  }

  if (log.doMgL != null && log.doMgL < SAFE_DO) {
    out.push({ type: 'DO_LOW', severity: 'CRITICAL', message: `DO ${log.doMgL} < ${SAFE_DO} mg/L — aerate.`, thresholdValue: SAFE_DO, actualValue: log.doMgL });
  }

  if (deaths != null && survivors != null && survivors > 0 && deaths / survivors > 0.01) {
    out.push({ type: 'MORTALITY_SPIKE', severity: 'CRITICAL', message: `${deaths} deaths (>1% of ${survivors} survivors) — inspect pond.`, actualValue: deaths });
  }
  return out;
}
