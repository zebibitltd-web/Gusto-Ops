'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BackfillInputForm } from './forms/BackfillInputForm';

interface ReceiptRow {
  id: string; vendor: string; itemType: string; itemName: string;
  quantity: number; unit: string; totalAmount: number;
  deliveryDate: string; receiptNo: string | null;
}

export function BackfillInputsSection({
  batchId, vendors, initialReceipts,
}: {
  batchId: string; vendors: { id: string; name: string; type: string }[]; initialReceipts: ReceiptRow[];
}) {
  const [showForm, setShowForm] = useState(initialReceipts.length === 0);
  const router = useRouter();
  const feedCount = initialReceipts.filter(r => r.itemType === 'FEED').length;

  function handleSaved() { router.refresh(); }

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Add past purchases from vendors. They appear in the batch cost, FCR close-out, and vendor ledger.
      </p>

      {feedCount > 0 && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
          <strong>{feedCount} feed receipt{feedCount !== 1 ? 's' : ''}</strong> backfilled. Leave &quot;Feed already fed&quot; at <strong>0</strong> in Step 2 to avoid double-counting.
        </div>
      )}

      {initialReceipts.length > 0 && (
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <div className="overflow-x-auto w-full"><table className="data-table">
            <thead><tr><th>Date</th><th>Vendor</th><th>Item</th><th className="text-right">Qty</th><th className="text-right">Amount</th><th>Receipt</th></tr></thead>
            <tbody>
              {initialReceipts.map(r => (
                <tr key={r.id}>
                  <td>{r.deliveryDate}</td>
                  <td>{r.vendor}</td>
                  <td>{r.itemType} — {r.itemName}</td>
                  <td className="text-right">{r.quantity} {r.unit}</td>
                  <td className="text-right">₦{r.totalAmount.toLocaleString()}</td>
                  <td>{r.receiptNo ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      )}

      {showForm
        ? <BackfillInputForm batchId={batchId} vendors={vendors} onSaved={handleSaved} />
        : <button type="button" className="btn-sm" onClick={() => setShowForm(true)}>+ Add another historical input</button>}
    </div>
  );
}
