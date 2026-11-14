'use client';
import { useState } from 'react';
import { createMemo, markMemoRead } from '@/app/actions/memos';

export function MemoList({ memos, currentUserId, siteIds }: { memos: any[], currentUserId: string, siteIds: string[] }) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ title: '', body: '' });
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await createMemo({ siteId: siteIds[0], title: form.title, body: form.body });
    setBusy(false);
    if (res.ok) { setShowForm(false); setForm({ title: '', body: '' }); }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button onClick={() => setShowForm(!showForm)} className="btn">+ New Memo</button>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="card p-4 space-y-3">
          <input value={form.title} onChange={e => setForm({...form, title: e.target.value})} className="input" placeholder="Title" required />
          <textarea value={form.body} onChange={e => setForm({...form, body: e.target.value})} className="input" rows={3} placeholder="Message..." required />
          <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Post Memo'}</button>
        </form>
      )}

      <div className="space-y-2">
        {memos.map(m => {
          const isToMe = m.toUserId === currentUserId || (m.toUserId === null && m.fromUserId !== currentUserId);
          return (
            <div key={m.id} className={`card p-4 ${!m.readAt && isToMe ? 'border-teal-200 bg-teal-50/30' : ''}`}>
              <div className="flex justify-between items-start mb-2">
                <div>
                  <h3 className="font-semibold text-slate-900">{m.title}</h3>
                  <p className="text-xs text-slate-500">From {m.fromUser.name} ({m.fromUser.role}) · To {m.toUser ? m.toUser.name : 'Everyone'}</p>
                </div>
                {!m.readAt && isToMe && <button onClick={() => markMemoRead(m.id)} className="btn-sm">Mark Read</button>}
              </div>
              <p className="text-sm text-slate-700 whitespace-pre-wrap">{m.body}</p>
            </div>
          );
        })}
        {memos.length === 0 && <p className="text-sm text-slate-500 text-center py-8">No memos yet.</p>}
      </div>
    </div>
  );
}
