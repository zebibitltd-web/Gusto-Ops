'use client';
import { useState } from 'react';
import { approveSale, rejectSale } from '@/app/actions/sale-approval';

export function SaleApprovalActions({ saleId }: { saleId: string }) {
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');

  async function handleApprove() {
    setBusy(true); setMsg('');
    const res = await approveSale(saleId);
    setBusy(false);
    if (!res.ok) setMsg(res.message);
  }

  async function handleReject() {
    if (!reason) { setMsg('Reason required'); return; }
    setBusy(true); setMsg('');
    const res = await rejectSale(saleId, reason);
    setBusy(false);
    if (!res.ok) setMsg(res.message);
  }

  return (
    <div className="card p-5 border-sky-200 bg-sky-50">
      <h2 className="font-semibold text-sky-900 mb-2">Approval Required</h2>
      <p className="text-sm text-sky-800 mb-4">This sale was created by a Farm Hand and must be approved before it hits the ledger.</p>
      
      {rejecting ? (
        <div className="space-y-2">
          <input value={reason} onChange={e => setReason(e.target.value)} className="input" placeholder="Reason for rejection" />
          <div className="flex gap-2">
            <button onClick={handleReject} disabled={busy} className="btn-danger">Confirm Reject</button>
            <button onClick={() => setRejecting(false)} disabled={busy} className="btn-secondary">Cancel</button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <button onClick={handleApprove} disabled={busy} className="btn">Approve Sale</button>
          <button onClick={() => setRejecting(true)} disabled={busy} className="btn-secondary text-rose-600">Reject</button>
        </div>
      )}
      {msg && <p className="text-sm text-rose-700 mt-2">{msg}</p>}
    </div>
  );
}
