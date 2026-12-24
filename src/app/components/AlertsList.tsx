'use client';
import { useState, useTransition } from 'react';
import { acknowledgeAlert, acknowledgeAllAlerts } from '@/app/actions/alerts';

interface AlertItem {
  id: string;
  type: string;
  severity: string;
  message: string;
  createdAt: Date;
}

export function AlertsList({
  alerts,
  allowAcknowledge = true,
  limit,
}: {
  alerts: AlertItem[];
  allowAcknowledge?: boolean;
  /** Show only this many alerts, the rest behind "Show N more" in a scrolling area (for cards). */
  limit?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const [pending, startTransition] = useTransition();
  const [allPending, startAllTransition] = useTransition();

  if (alerts.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <div className="empty-state-title">All clear</div>
        <div className="empty-state-desc">No unresolved alerts.</div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {allowAcknowledge && alerts.length > 1 && (
        <div className="flex justify-end">
          <button
            type="button"
            className="btn-sm"
            disabled={allPending}
            onClick={() => startAllTransition(async () => { await acknowledgeAllAlerts(); })}
          >
            {allPending ? 'Acknowledging…' : `Acknowledge all (${alerts.length})`}
          </button>
        </div>
      )}
      <ul className={`space-y-2 ${expanded && limit ? 'max-h-80 overflow-y-auto pr-1' : ''}`}>
        {(limit && !expanded ? alerts.slice(0, limit) : alerts).map(a => {
          const critical = a.severity === 'CRITICAL';
          // HYDRATION FIX: Use ISO string formatting instead of toLocaleString
          const dateStr = new Date(a.createdAt).toISOString().replace('T', ' ').slice(0, 16);
          
          return (
            <li key={a.id} className={`rounded-lg border p-3 ${critical ? 'bg-rose-50 border-rose-200' : 'bg-amber-50 border-amber-200'}`}>
              <div className="flex items-start gap-2">
                <span className={`mt-0.5 w-2 h-2 rounded-full flex-shrink-0 ${critical ? 'bg-rose-500' : 'bg-amber-500'}`} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={critical ? 'badge-danger' : 'badge-warning'}>{a.type}</span>
                    <span className="text-xs text-slate-500">{dateStr}</span>
                  </div>
                  <p className={`text-sm mt-1 ${limit ? 'line-clamp-2' : ''} ${critical ? 'text-rose-900' : 'text-amber-900'}`} title={a.message}>{a.message}</p>
                  {allowAcknowledge && (
                    <div className="mt-2">
                      <button
                        type="button"
                        className="btn-sm"
                        disabled={pending}
                        onClick={() => startTransition(async () => { await acknowledgeAlert(a.id); })}
                      >
                        {pending ? '…' : 'Done'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {limit && alerts.length > limit && (
        <button type="button" className="text-xs font-medium text-slate-600 underline decoration-dotted" onClick={() => setExpanded(e => !e)}>
          {expanded ? 'Show fewer' : `Show ${alerts.length - limit} more`}
        </button>
      )}
    </div>
  );
}
