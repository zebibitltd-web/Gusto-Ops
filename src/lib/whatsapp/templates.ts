export const TEMPLATES = {
  critical_alert:  { name: process.env.WA_TPL_CRITICAL ?? 'gusto_critical_alert' },
  missed_log:      { name: process.env.WA_TPL_MISSED ?? 'gusto_missed_log' },
  daily_digest:    { name: process.env.WA_TPL_DIGEST ?? 'gusto_daily_digest' },
  overdue_invoice: { name: process.env.WA_TPL_OVERDUE ?? 'gusto_overdue_invoice' },
  biomass_gap:     { name: process.env.WA_TPL_GAP ?? 'gusto_biomass_gap' },
} as const;
export type TemplateKey = keyof typeof TEMPLATES;
