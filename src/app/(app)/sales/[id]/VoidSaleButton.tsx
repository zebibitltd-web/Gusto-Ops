'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { promptText, confirmAction, notify } from '@/lib/ui/dialogs';
import { voidSaleAction } from '@/app/actions/sale-void';

/** Manager/Owner: cancel a wrong invoice. Payments must be reversed first; to correct it, void and enter a new sale. */
export function VoidSaleButton({ saleId, invoiceNo, hasPayments }: { saleId: string; invoiceNo: string; hasPayments: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function onClick() {
    if (busy) return;
    if (hasPayments) { notify('Reverse this invoice\'s payments first (Payments, Reverse), then void it.'); return; }
    const reason = await promptText(`Why is ${invoiceNo} being voided? The invoice stays on record and stops counting in sales, stock and what the buyer owes.`, { title: 'Void invoice', confirmLabel: 'Continue', required: true, placeholder: 'e.g. wrong price, wrong buyer' });
    if (!reason || reason.trim().length < 3) return;
    if (!(await confirmAction(`Void ${invoiceNo}? This cannot be undone. To correct it, enter a new sale afterwards.`, { title: 'Void invoice', confirmLabel: 'Void invoice', danger: true }))) return;
    setBusy(true);
    const r = await voidSaleAction({ saleId, reason: reason.trim() });
    setBusy(false);
    if (r.ok) { notify(r.data.harvestRemoved ? 'Invoice voided. The fish sold from the pond are back in the pond.' : 'Invoice voided.', 'success'); router.refresh(); }
    else notify(r.message);
  }

  return (
    <section className="card p-4 flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-slate-600">Wrong price, quantity or buyer? Void this invoice, then enter the correct sale.</p>
      <button type="button" onClick={onClick} disabled={busy} className="btn-secondary text-rose-600 disabled:opacity-50">{busy ? 'Voiding…' : 'Void invoice…'}</button>
    </section>
  );
}
