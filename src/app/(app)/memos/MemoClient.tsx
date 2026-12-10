'use client';
import { useRouter } from 'next/navigation';
import { EmptyState } from '@/app/components/EmptyState';
import { useState, useTransition } from 'react';
import { createMemoThread, sendMemoMessage, markThreadRead, getThreadMessages } from '@/app/actions/memos';

type Site = { id: string; name: string };
type Thread = {
  id: string;
  title: string;
  targetRole: string;
  updatedAt: Date;
  messages: { body: string; createdAt: Date; fromUser: { name: string } }[];
};
type Message = { id: string; body: string; createdAt: Date; fromUser: { name: string } };

export function MemoClient({ 
  initialThreads, 
  currentUserId, 
  sites, 
  role 
}: { 
  initialThreads: Thread[]; 
  currentUserId: string; 
  sites: Site[]; 
  role: string; 
}) {
  const [threads, setThreads] = useState(initialThreads);
  const [selectedThread, setSelectedThread] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  // Compose form state
  const [title, setTitle] = useState('');
  const [targetRole, setTargetRole] = useState('ALL');
  const [body, setBody] = useState('');

  async function handleOpenThread(thread: Thread) {
    setSelectedThread(thread);
    startTransition(async () => {
      const res = await getThreadMessages(thread.id);
      if (res.ok && res.data) {
        setMessages(res.data);
        // Mark as read silently
        markThreadRead(thread.id);
      }
    });
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await createMemoThread({ title, targetRole, firstMessage: body });
      if (res.ok) {
        setIsComposeOpen(false);
        setTitle(''); setBody('');
        router.refresh(); // Replaces window.location.reload()
      } else {
        alert(res.message || 'Failed to create');
      }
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

  // --- RENDER THREAD VIEW ---
  if (selectedThread) {
    return (
      <div className="flex flex-col h-full bg-white rounded-lg shadow">
        <div className="p-4 border-b flex justify-between items-center bg-gray-50">
          <div>
            <h2 className="text-lg font-bold">{selectedThread.title}</h2>
            <p className="text-sm text-gray-500">Target: {selectedThread.targetRole}</p>
          </div>
          <button onClick={() => setSelectedThread(null)} className="text-gray-500 hover:text-gray-800 font-semibold text-sm">
            ← Back to Memos
          </button>
        </div>
        
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.map((m) => (
            <div key={m.id} className={`flex flex-col ${m.fromUser.name === 'You' ? 'items-end' : 'items-start'}`}>
              <span className="text-xs text-gray-500 mb-1">{m.fromUser.name} • {new Date(m.createdAt).toLocaleString()}</span>
              <div className="bg-gray-100 p-3 rounded-lg max-w-[80%] text-sm text-gray-800">
                {m.body}
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleReply} className="p-4 border-t flex gap-2 bg-gray-50">
          <input 
            type="text" 
            value={body} 
            onChange={e => setBody(e.target.value)} 
            placeholder="Type a reply..." 
            className="flex-1 border rounded-md px-3 py-2 text-sm"
            disabled={isPending}
          />
          <button type="submit" disabled={isPending || !body.trim()} className="bg-teal-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-teal-700 disabled:opacity-50">
            Send
          </button>
        </form>
      </div>
    );
  }

  // --- RENDER LIST VIEW ---
  return (
    <div className="h-full flex flex-col">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Memos</h1>
          <p className="text-sm text-gray-500">Internal notes and requests</p>
        </div>
        <button onClick={() => setIsComposeOpen(true)} className="bg-teal-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-teal-700">
          + New Memo
        </button>
      </div>

      {/* Compose Modal */}
      {isComposeOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg p-6 w-full max-w-md shadow-xl">
            <h2 className="text-xl font-bold mb-4">New Memo</h2>
            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Title</label>
                <input type="text" required value={title} onChange={e => setTitle(e.target.value)} className="w-full border rounded-md px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Send To</label>
                <select value={targetRole} onChange={e => setTargetRole(e.target.value)} className="w-full border rounded-md px-3 py-2 text-sm">
                  <option value="ALL">All Staff</option>
                  <option value="OWNER">Owners Only</option>
                  <option value="MANAGER">Managers Only</option>
                  <option value="FARM_HAND">Farm Hands Only</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Message</label>
                <textarea required rows={4} value={body} onChange={e => setBody(e.target.value)} className="w-full border rounded-md px-3 py-2 text-sm" />
              </div>
              <div className="flex justify-end gap-2 mt-6">
                <button type="button" onClick={() => setIsComposeOpen(false)} className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-md">Cancel</button>
                <button type="submit" disabled={isPending} className="bg-teal-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-teal-700 disabled:opacity-50">Send Memo</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* List */}
      <div className="flex-1 bg-white rounded-lg shadow overflow-hidden">
        
{threads.length === 0 ? (
          <div className="h-full flex items-center justify-center text-gray-500 text-sm">
            No memos yet.
          </div>
        ) : (


          <ul className="divide-y divide-gray-100">
            {threads.map(t => (
              <li key={t.id} onClick={() => handleOpenThread(t)} className="p-4 hover:bg-gray-50 cursor-pointer transition-colors">
                <div className="flex justify-between items-start mb-1">
                  <h3 className="font-semibold text-gray-900 text-sm">{t.title}</h3>
                  <span className="text-xs text-gray-400">{new Date(t.updatedAt).toLocaleDateString()}</span>
                </div>
                <p className="text-sm text-gray-500 line-clamp-1">
                  {t.messages[0]?.fromUser.name}: {t.messages[0]?.body}
                </p>
                <span className="inline-block mt-2 bg-teal-50 text-teal-700 text-xs px-2 py-0.5 rounded-full font-medium">
                  {t.targetRole === 'ALL' ? 'All Staff' : t.targetRole}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
