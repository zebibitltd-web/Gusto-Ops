/**
 * Pure rules for correcting a vendor receipt without breaking FIFO feed costing.
 * - Quantity can never drop below what has already been consumed.
 * - A price change re-prices the consumption layers drawn from this receipt.
 * - The new total can never fall below what has already been paid.
 */
export interface ReceiptState {
  itemType: string;
  unit: string;
  quantity: number;
  remainingQty: number | null;
  unitPrice: number;
  paidAmount: number;
  feedProductId: string | null;
  kgPerBag: number | null;
  voided: boolean;
}
export interface ReceiptEdit { quantity?: number; unitPrice?: number }

export type EditPlan =
  | { ok: false; message: string }
  | {
      ok: true;
      quantity: number; remainingQty: number; unitPrice: number; totalAmount: number;
      /** Change to FeedProduct.stockKg (live feed receipts only). */
      stockKgDelta: number;
      repriceLayers: boolean; unitCostPerKg: number;
      paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID';
      changed: boolean;
    };

const EPS = 0.005;

export function kgPerUnit(r: Pick<ReceiptState, 'unit' | 'kgPerBag'>): number {
  if (r.unit === 'kg') return 1;
  if (r.unit === 'bag') return r.kgPerBag && r.kgPerBag > 0 ? r.kgPerBag : 1;
  return 0; // non-weight units do not move feed stock
}

export function consumedUnits(r: Pick<ReceiptState, 'quantity' | 'remainingQty'>): number {
  return Math.max(r.quantity - (r.remainingQty ?? r.quantity), 0);
}

export function paymentStatusFor(paid: number, total: number): 'UNPAID' | 'PARTIAL' | 'PAID' {
  if (paid <= EPS) return 'UNPAID';
  return paid >= total - EPS ? 'PAID' : 'PARTIAL';
}

export function planReceiptEdit(r: ReceiptState, e: ReceiptEdit): EditPlan {
  if (r.voided) return { ok: false, message: 'This receipt is voided and cannot be edited.' };
  const quantity = e.quantity ?? r.quantity;
  const unitPrice = e.unitPrice ?? r.unitPrice;
  if (!Number.isFinite(quantity) || quantity <= 0) return { ok: false, message: 'Quantity must be greater than zero.' };
  if (!Number.isFinite(unitPrice) || unitPrice < 0) return { ok: false, message: 'Unit price cannot be negative.' };

  const used = consumedUnits(r);
  if (quantity + 1e-9 < used) {
    return { ok: false, message: `${used} ${r.unit} of this receipt has already been used, so the quantity cannot be below ${used}.` };
  }
  const totalAmount = Math.round(quantity * unitPrice * 100) / 100;
  if (totalAmount + EPS < r.paidAmount) {
    return { ok: false, message: `₦${r.paidAmount.toLocaleString('en-US')} has already been paid, so the total cannot be lower than that.` };
  }
  const live = r.itemType === 'FEED' && !!r.feedProductId;
  const k = kgPerUnit(r);
  return {
    ok: true,
    quantity, unitPrice, totalAmount,
    remainingQty: quantity - used,
    stockKgDelta: live ? (quantity - r.quantity) * k : 0,
    repriceLayers: r.itemType === 'FEED' && Math.abs(unitPrice - r.unitPrice) > 1e-9,
    unitCostPerKg: k > 0 ? unitPrice / k : unitPrice,
    paymentStatus: paymentStatusFor(r.paidAmount, totalAmount),
    changed: quantity !== r.quantity || unitPrice !== r.unitPrice,
  };
}

export function planPayment(total: number, paid: number, amount: number):
  { ok: false; message: string } | { ok: true; newPaid: number; status: 'UNPAID' | 'PARTIAL' | 'PAID' } {
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, message: 'Payment must be greater than zero.' };
  if (paid + amount > total + EPS) {
    return { ok: false, message: `Only ₦${Math.max(total - paid, 0).toLocaleString('en-US')} is outstanding.` };
  }
  const newPaid = Math.round((paid + amount) * 100) / 100;
  return { ok: true, newPaid, status: paymentStatusFor(newPaid, total) };
}

export function planVoid(r: ReceiptState, stockKg: number | null):
  { ok: false; message: string } | { ok: true; stockKgDelta: number } {
  if (r.voided) return { ok: false, message: 'Already voided.' };
  if (consumedUnits(r) > 1e-9) return { ok: false, message: 'Part of this receipt has already been used (fed or stocked), so it cannot be voided. Edit the quantity instead.' };
  if (r.paidAmount > EPS) return { ok: false, message: 'Payments are recorded against this receipt. Void is only allowed for unpaid receipts.' };
  const live = r.itemType === 'FEED' && !!r.feedProductId;
  const delta = live ? -r.quantity * kgPerUnit(r) : 0;
  if (live && stockKg !== null && stockKg + delta < -1e-9) {
    return { ok: false, message: 'Voiding would make feed stock negative; adjust stock first.' };
  }
  return { ok: true, stockKgDelta: delta };
}
