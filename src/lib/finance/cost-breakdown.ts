/**
 * Single source of truth for what a batch has cost.
 * Closeout, projection, the batch page and analytics all use this so they reconcile.
 * Pure: all database reads happen in server/services/cost.service.ts.
 */
export interface CostRaw {
  /** List cost/kg of the batch's feed product, used only for estimates. */
  batchFeedCostPerKg: number;
  /** Receipts linked to this batch (batchId set). */
  receipts: { itemType: string; isBackfill: boolean; unit: string; quantity: number; totalAmount: number }[];
  /** Daily logs: kg fed, FIFO cost (null = logged before FIFO costing), and that product's list cost/kg. */
  logs: { feedActualKg: number | null; feedCost: number | null; productCostPerKg: number | null }[];
  /** Σ cost of FIFO slices that no receipt covered (already inside feedCost, but estimated). */
  estimatedLayerCost: number;
  costRecords: { category: string; amount: number }[];
  harvestCosts: number;
  bills: { type: string; amount: number }[];
  pondExpenses: number;
  onboardingPriorFeedKg: number;
}

export interface CostLine { key: string; label: string; amount: number; isEstimate: boolean }
export interface CostBreakdown {
  lines: CostLine[];
  total: number;
  /** Portion of `total` that is an estimate rather than a recorded cost. */
  estimatedTotal: number;
  warnings: string[];
  /** Real feed cost per kg actually fed from the system (null if none). */
  feedFifoCost: number;
}

const OPENING = ['OPENING_FEED', 'OPENING_FINGERLINGS', 'OPENING_OTHER'] as const;
/** Cost that moved with fish between batches. *_EST are the estimated share of that cost. */
const TRANSFER = ['TRANSFER_IN', 'TRANSFER_IN_EST', 'TRANSFER_OUT', 'TRANSFER_OUT_EST'] as const;
const FISH_STOCK = ['FINGERLINGS', 'LIVE_FISH'];

const BILL_LABELS: Record<string, string> = {
  RENT: 'Pond rent', POWER: 'Power', POWER_ACTUAL: 'Diesel (emergency)', DIESEL: 'Diesel (emergency)',
};

export function buildCostBreakdown(raw: CostRaw): CostBreakdown {
  const lines: CostLine[] = [];
  const warnings: string[] = [];
  const add = (key: string, label: string, amount: number, isEstimate = false) => {
    if (amount > 0) lines.push({ key, label, amount, isEstimate });
  };
  // Transfers can be negative (cost handed to another pond), so they use a signed adder.
  const addSigned = (key: string, label: string, amount: number, isEstimate = false) => {
    if (Math.abs(amount) > 1e-9) lines.push({ key, label, amount, isEstimate });
  };
  const opening = (cat: string) => raw.costRecords.filter(c => c.category === cat).reduce((a, c) => a + c.amount, 0);

  // Fingerlings / purchased fish
  const fishReceipts = raw.receipts.filter(r => FISH_STOCK.includes(r.itemType)).reduce((a, r) => a + r.totalAmount, 0);
  const openingFish = opening('OPENING_FINGERLINGS');
  add('fingerlings', 'Fingerlings', fishReceipts + openingFish);
  if (fishReceipts + openingFish === 0) warnings.push('Fingerling cost is not recorded for this batch.');

  // Feed
  const backfillReceipts = raw.receipts.filter(r => r.itemType === 'FEED' && r.isBackfill);
  const backfillCost = backfillReceipts.reduce((a, r) => a + r.totalAmount, 0);
  const backfillKg = backfillReceipts.filter(r => r.unit === 'kg').reduce((a, r) => a + r.quantity, 0);
  const openingFeed = opening('OPENING_FEED');
  add('feed_prior', 'Prior feed (before system)', backfillCost + openingFeed);
  if (backfillKg === 0 && openingFeed === 0 && raw.onboardingPriorFeedKg > 0) {
    add('feed_prior_est', 'Prior feed (estimated at list price)', raw.onboardingPriorFeedKg * raw.batchFeedCostPerKg, true);
  }

  const feedFifoCost = raw.logs.reduce((a, l) => a + (l.feedCost ?? 0), 0);
  const realFifo = Math.max(feedFifoCost - raw.estimatedLayerCost, 0);
  add('feed_fifo', 'Feed consumed (FIFO)', realFifo);
  add('feed_fifo_est', 'Feed not covered by receipts (list price)', raw.estimatedLayerCost, true);
  const unpricedEstimate = raw.logs
    .filter(l => (l.feedActualKg ?? 0) > 0 && l.feedCost == null)
    .reduce((a, l) => a + (l.feedActualKg ?? 0) * (l.productCostPerKg ?? raw.batchFeedCostPerKg), 0);
  add('feed_legacy_est', 'Feed logged before FIFO costing (estimated)', unpricedEstimate, true);

  // Other batch-linked inputs (medication, chemicals, transport, ...). FEED stock receipts are
  // NOT batch cost: feed reaches the batch through FIFO consumption above.
  const otherInputs = raw.receipts
    .filter(r => r.itemType !== 'FEED' && !FISH_STOCK.includes(r.itemType))
    .reduce((a, r) => a + r.totalAmount, 0);
  add('inputs_other', 'Other inputs', otherInputs);
  add('opening_other', 'Other opening costs', opening('OPENING_OTHER'));

  add('misc', 'Other batch costs',
    raw.costRecords
      .filter(c => !(OPENING as readonly string[]).includes(c.category) && !(TRANSFER as readonly string[]).includes(c.category))
      .reduce((a, c) => a + c.amount, 0));
  addSigned('transfer_in', 'Cost transferred in (fish & feed)', opening('TRANSFER_IN'));
  addSigned('transfer_in_est', 'Cost transferred in (estimated part)', opening('TRANSFER_IN_EST'), true);
  addSigned('transfer_out', 'Cost transferred out with fish', -opening('TRANSFER_OUT'));
  addSigned('transfer_out_est', 'Cost transferred out (estimated part)', -opening('TRANSFER_OUT_EST'), true);
  add('harvest', 'Harvest costs', raw.harvestCosts);

  // Utilities
  const byType = new Map<string, number>();
  for (const b of raw.bills) byType.set(b.type, (byType.get(b.type) ?? 0) + b.amount);
  for (const [type, amt] of byType) add(`bill_${type}`, BILL_LABELS[type] ?? `Shared: ${type.replace(/_/g, ' ').toLowerCase()}`, amt);

  add('pond_expenses', 'Pond expenses', raw.pondExpenses);

  const total = lines.reduce((a, l) => a + l.amount, 0);
  const estimatedTotal = lines.filter(l => l.isEstimate).reduce((a, l) => a + l.amount, 0);
  if (estimatedTotal > 0) warnings.push(`Includes ₦${Math.round(estimatedTotal).toLocaleString('en-US')} of estimated cost.`);
  return { lines, total, estimatedTotal, warnings, feedFifoCost };
}
