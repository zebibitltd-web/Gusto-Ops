'use client';
import { notify, confirmAction } from '@/lib/ui/dialogs';
import { useRouter } from 'next/navigation';
import { EmptyState } from '@/app/components/EmptyState';
import { useState, useTransition } from 'react';
import { createMemoThread, sendMemoMessage, markThreadRead, getThreadMessages, toggleMemoReaction, deleteMemoMessage, deleteMemoThread } from '@/app/actions/memos';

type Site = { id: string; name: string };
type Thread = {
  id: string; title: string; targetRole: string; updatedAt: Date; createdById: string;
  messages: { body: string; createdAt: Date; deletedAt?: Date | null; fromUser: { name: string } }[];
};
type Message = { id: string; body: string; createdAt: Date; fromUser: { name: string }, reactions?: Record<string, string[]>; deletedAt?: Date | null; canDelete?: boolean };

export function MemoClient({ 
  initialThreads, currentUserId, sites, role 
}: { 
  initialThreads: Thread[]; currentUserId: string; sites: Site[]; role: string; 
}) {
  const [tab, setTab] = useState<'inbox' | 'sent'>('inbox');
  const [selectedThread, setSelectedThread] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  const [title, setTitle] = useState('');
  const [targetRole, setTargetRole] = useState('ALL');
  const [body, setBody] = useState('');

  const displayThreads = initialThreads.filter(t => 
    tab === 'inbox' ? t.createdById !== currentUserId : t.createdById === currentUserId
  );

  async function handleOpenThread(thread: Thread) {
    setSelectedThread(thread);
    startTransition(async () => {
      const res = await getThreadMessages(thread.id);
      if (res.ok && res.data) {
        setMessages(res.data);
        markThreadRead(thread.id);
        router.refresh(); // Clear bell count
      }
    });
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await createMemoThread({ title, targetRole, firstMessage: body });
      if (res.ok) {
        setIsComposeOpen(false); setTitle(''); setBody('');
        router.refresh();
      } else notify(res.message || 'Failed to create');
    });
  }

  async function handleReply(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedThread || !body.trim()) return;
    startTransition(async () => {
      const res = await sendMemoMessage({ threadId: selectedThread.id, body });
      if (res.ok) {
        setBody('');
        const msgRes = await getThreadMessages(selectedThread.id);
        if (msgRes.ok && msgRes.data) setMessages(msgRes.data);
      }
    });
  }

  async function handleDeleteMessage(msgId: string) {
    if (!(await confirmAction('Remove this message? Others will see "Message removed" in its place.', { title: 'Remove message', confirmLabel: 'Remove', danger: true }))) return;
    const res = await deleteMemoMessage(msgId);
    if (!res.ok) { notify(res.message); return; }
    setMessages(prev => prev.map(m => m.id === msgId ? { ...m, body: '', deletedAt: new Date(), canDelete: false, reactions: {} } : m));
    router.refresh();
  }

  async function handleDeleteThread(thread: Thread) {
    if (!(await confirmAction(`Delete "${thread.title}" and all its messages for everyone? This cannot be undone.`, { title: 'Delete thread', confirmLabel: 'Delete', danger: true }))) return;
    const res = await deleteMemoThread(thread.id);
    if (!res.ok) { notify(res.message); return; }
    setSelectedThread(null);
    router.refresh();
  }

  async function handleReact(msgId: string, emoji: string) {
    // Optimistic UI update
    setMessages(prev => prev.map(m => {
      if (m.id !== msgId) return m;
      const reactions = { ...(m.reactions || {}) };
      const users = reactions[emoji] || [];
      if (users.includes(currentUserId)) {
        reactions[emoji] = users.filter(id => id !== currentUserId);
      } else {
        reactions[emoji] = [...users, currentUserId];
      }
      return { ...m, reactions };
    }));
    await toggleMemoReaction(msgId, emoji);
  }

  if (selectedThread) {
    return (
      <div className="flex flex-col h-[calc(100vh-6rem)] bg-white rounded-xl shadow-sm border border-slate-200">
        <div className="p-4 border-b flex justify-between items-center bg-slate-50 rounded-t-xl">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{selectedThread.title}</h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">Target: {selectedThread.targetRole}</p>
          </div>
          <div className="flex items-center gap-1">
            {(role === 'OWNER' || role === 'MANAGER' || selectedThread.createdById === currentUserId) && (
              <button onClick={() => handleDeleteThread(selectedThread)} className="text-rose-600 hover:bg-rose-50 font-semibold text-sm px-3 min-h-11 sm:min-h-0 sm:py-1.5 rounded-md transition-colors">Delete thread</button>
            )}
            <button onClick={() => setSelectedThread(null)} className="text-slate-500 hover:text-slate-800 font-semibold text-sm px-3 min-h-11 sm:min-h-0 sm:py-1.5 hover:bg-slate-200 rounded-md transition-colors">← Back</button>
          </div>
        </div>
        
        <div className="flex-1 overflow-y-auto p-4 space-y-6 bg-slate-50/50">
          {messages.map((m) => (
            <div key={m.id} className={`flex flex-col ${m.fromUser.name === 'You' ? 'items-end' : 'items-start'}`}>
              <span className="text-[11px] font-medium text-slate-500 mb-1 px-1">{m.fromUser.name} • {new Date(m.createdAt).toLocaleString('en-GB', { hour: '2-digit', minute:'2-digit', day: 'numeric', month:'short' })}</span>
              <div className="relative group max-w-[85%]">
                {m.deletedAt ? (
                  <div className="p-3.5 rounded-2xl text-sm italic text-slate-500 border border-dashed border-slate-300 bg-slate-50">Message removed</div>
                ) : (
                  <div className={`p-3.5 rounded-2xl text-sm whitespace-pre-wrap ${m.fromUser.name === 'You' ? 'bg-teal-600 text-white rounded-tr-sm' : 'bg-white border border-slate-200 text-slate-800 rounded-tl-sm shadow-sm'}`}>
                    {m.body}
                  </div>
                )}
                {m.canDelete && <button type="button" onClick={() => handleDeleteMessage(m.id)} className="mt-1 text-[11px] font-medium text-slate-400 hover:text-rose-600 min-h-8 px-1">Remove</button>}
                {/* Reactions Bar */}
                {!m.deletedAt && <div className={`flex gap-1 mt-1 ${m.fromUser.name === 'You' ? 'justify-end' : 'justify-start'}`}>
                  {Object.entries(m.reactions || {}).map(([emoji, users]) => {
                    if (!users || users.length === 0) return null;
                    const hasReacted = users.includes(currentUserId);
                    return (
                      <button key={emoji} onClick={() => handleReact(m.id, emoji)} className={`text-xs px-1.5 py-0.5 rounded-full border ${hasReacted ? 'bg-teal-50 border-teal-200 text-teal-700' : 'bg-white border-slate-200 text-slate-500'}`}>
                        {emoji} {users.length}
                      </button>
                    );
                  })}
                  <div className="opacity-0 group-hover:opacity-100 transition-opacity flex gap-1 bg-white border border-slate-200 rounded-full px-1.5 py-0.5 shadow-sm">
                    {['👍', '✅', '⚠️'].map(e => <button key={e} onClick={() => handleReact(m.id, e)} className="text-xs hover:scale-125 transition-transform">{e}</button>)}
                  </div>
                </div>}
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleReply} className="p-4 border-t bg-white rounded-b-xl flex gap-3">
          <textarea 
            value={body} onChange={e => setBody(e.target.value)} placeholder="Write a reply..." 
            className="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none resize-none" rows={2} disabled={isPending}
          />
          <button type="submit" disabled={isPending || !body.trim()} className="bg-teal-600 text-white px-5 py-2 rounded-lg text-sm font-medium hover:bg-teal-700 disabled:opacity-50 self-end shadow-sm">Reply</button>
        </form>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Memos</h1>
          <p className="text-sm text-slate-500">Internal notes and requests</p>
        </div>
        <button onClick={() => setIsComposeOpen(true)} className="bg-teal-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-teal-700 shadow-sm transition-colors">+ Compose</button>
      </div>

      <div className="flex gap-1 border-b border-slate-200 mb-4">
        <button onClick={() => setTab('inbox')} className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${tab === 'inbox' ? 'border-teal-600 text-teal-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>Inbox</button>
        <button onClick={() => setTab('sent')} className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${tab === 'sent' ? 'border-teal-600 text-teal-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>Sent</button>
      </div>

      {isComposeOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-6 w-full max-w-lg shadow-2xl animate-fade-in">
            <h2 className="text-xl font-bold text-slate-900 mb-4">New Memo</h2>
            <form onSubmit={handleCreate} className="space-y-4">
              <div><label className="label">Subject</label><input type="text" required value={title} onChange={e => setTitle(e.target.value)} className="input" placeholder="E.g., Shift Handover Notes" /></div>
              <div><label className="label">Send To</label><select value={targetRole} onChange={e => setTargetRole(e.target.value)} className="input"><option value="ALL">All Staff</option><option value="OWNER">Owners</option><option value="MANAGER">Managers</option><option value="FARM_HAND">Farm Hands</option></select></div>
              <div><label className="label">Message</label><textarea required rows={5} value={body} onChange={e => setBody(e.target.value)} className="input resize-none" placeholder="Type your message..." /></div>
              <div className="flex justify-end gap-2 mt-6">
                <button type="button" onClick={() => setIsComposeOpen(false)} className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg">Cancel</button>
                <button type="submit" disabled={isPending} className="bg-teal-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-teal-700 disabled:opacity-50">Send Memo</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="flex-1 bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        {displayThreads.length === 0 ? (
          <div className="h-full flex items-center justify-center p-8"><EmptyState title={tab === 'inbox' ? 'Inbox is empty' : 'No sent memos'} message={tab === 'inbox' ? 'Memos sent to you will appear here.' : 'Memos you send will appear here.'} icon="✉️" /></div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {displayThreads.map(t => (
              <li key={t.id} onClick={() => handleOpenThread(t)} className="p-4 hover:bg-slate-50 cursor-pointer transition-colors">
                <div className="flex justify-between items-start mb-1">
                  <h3 className="font-semibold text-slate-900 text-sm">{t.title}</h3>
                  <span className="text-xs text-slate-500">{new Date(t.updatedAt).toLocaleDateString()}</span>
                </div>
                <p className="text-sm text-slate-500 line-clamp-1">{t.messages[0]?.fromUser.name}: {t.messages[0]?.deletedAt ? 'Message removed' : t.messages[0]?.body}</p>
                <span className="inline-block mt-2 bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-md font-bold">{t.targetRole === 'ALL' ? 'All Staff' : t.targetRole}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
