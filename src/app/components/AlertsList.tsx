export function AlertsList({ alerts }: { alerts: { id: string; type: string; severity: string; message: string; createdAt: Date }[] }) {
  if (alerts.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
        </div>
        <div className="empty-state-title">All clear</div>
        <div className="empty-state-desc">No unresolved alerts.</div>
      </div>
    );
  }
  return (
    <ul className="space-y-2">
      {alerts.map(a => {
        const critical = a.severity === 'CRITICAL';
        return (
          <li key={a.id} className={`rounded-lg border p-3 ${critical ? 'bg-rose-50 border-rose-200' : 'bg-amber-50 border-amber-200'}`}>
            <div className="flex items-start gap-2">
              <span className={`mt-0.5 w-2 h-2 rounded-full flex-shrink-0 ${critical ? 'bg-rose-500' : 'bg-amber-500'}`} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={critical ? 'badge-danger' : 'badge-warning'}>{a.type}</span>
                  <span className="text-xs text-slate-500">{new Date(a.createdAt).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })}</span>
                </div>
                <p className={`text-sm mt-1 ${critical ? 'text-rose-900' : 'text-amber-900'}`}>{a.message}</p>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
