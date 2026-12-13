/** Pure FIFO planner. Receipts must already be ordered oldest-first. */
export interface FifoReceipt {
  id: string;
  /** Remaining quantity in the receipt's own unit ('kg' or 'bag'). */
  remainingUnits: number;
  /** Price per receipt unit. */
  unitPrice: number;
  /** kg in one receipt unit (1 for kg receipts, kgPerBag for bag receipts). */
  kgPerUnit: number;
}

export interface FifoSlice {
  receiptId: string | null;
  quantityKg: number;
  unitCostPerKg: number;
  unitsTaken: number;
  /** True when no receipt covered this slice and it was priced at the product list cost. */
  isEstimate: boolean;
}

export function planFifo(receipts: FifoReceipt[], kgNeeded: number, fallbackCostPerKg: number): FifoSlice[] {
  const slices: FifoSlice[] = [];
  let left = kgNeeded;
  for (const r of receipts) {
    if (left <= 1e-9) break;
    const kgPerUnit = r.kgPerUnit > 0 ? r.kgPerUnit : 1;
    const availableKg = Math.max(r.remainingUnits, 0) * kgPerUnit;
    if (availableKg <= 0) continue;
    const takeKg = Math.min(availableKg, left);
    slices.push({
      receiptId: r.id, quantityKg: takeKg, unitCostPerKg: r.unitPrice / kgPerUnit,
      unitsTaken: takeKg / kgPerUnit, isEstimate: false,
    });
    left -= takeKg;
  }
  if (left > 1e-9) {
    slices.push({ receiptId: null, quantityKg: left, unitCostPerKg: fallbackCostPerKg, unitsTaken: 0, isEstimate: true });
  }
  return slices;
}

export function sliceCost(slices: Pick<FifoSlice, 'quantityKg' | 'unitCostPerKg'>[]): number {
  return slices.reduce((a, s) => a + s.quantityKg * s.unitCostPerKg, 0);
}
