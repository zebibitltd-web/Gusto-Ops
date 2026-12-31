'use client';
import { useState } from 'react';
import { loadLogo } from '@/lib/documents/pdf';
import { notify } from '@/lib/ui/dialogs';
import type { StatementData } from '@/lib/documents/statement-pdf';

/** Builds the statement PDF in the browser (same engine as invoices), then downloads or shares it. */
export function StatementButton({ data, logoUrl }: { data: StatementData; logoUrl: string | null }) {
  const [busy, setBusy] = useState(false);

  async function make(action: 'download' | 'share') {
    if (busy) return;
    setBusy(true);
    try {
      const { buildStatementPdf, statementFileName } = await import('@/lib/documents/statement-pdf');
      const doc = buildStatementPdf(data, await loadLogo(logoUrl));
      const name = statementFileName(data);
      if (action === 'share' && typeof navigator.canShare === 'function') {
        const file = new File([doc.output('blob')], name, { type: 'application/pdf' });
        if (navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], title: `Statement ${data.buyer.name}` }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
        }
      }
      doc.save(name);
    } catch { notify('Could not create the statement. Try again.'); }
    finally { setBusy(false); }
  }

  return (
    <div className="inline-flex gap-2">
      <button type="button" className="btn-secondary" disabled={busy} onClick={() => make('download')}>{busy ? 'Preparing…' : 'Statement (PDF)'}</button>
      <button type="button" className="btn-secondary" disabled={busy} onClick={() => make('share')}>Share</button>
    </div>
  );
}
