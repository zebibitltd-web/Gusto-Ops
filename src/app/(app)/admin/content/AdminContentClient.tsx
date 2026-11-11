'use client';
import { useState } from 'react';
import { NoticeTab } from './NoticeTab';
import { TemplateTab } from './TemplateTab';

export interface NoticeRow {
  id: string; type: string; title: string; body: string;
  audience: string; active: boolean;
  startsAt: string | null; endsAt: string | null; createdAt: string;
}

export interface TemplateRow {
  id: string; key: string; body: string;
  enabled: boolean; approved: boolean; updatedAt: string;
}

export function AdminContentClient({
  initialNotices, initialTemplates,
}: {
  initialNotices: NoticeRow[];
  initialTemplates: TemplateRow[];
}) {
  const [tab, setTab] = useState<'notices' | 'templates'>('notices');

  return (
    <div className="space-y-4">
      <div className="flex gap-2 border-b border-slate-200">
        <button
          onClick={() => setTab('notices')}
          className={`px-4 py-2 text-sm transition-colors ${tab === 'notices' ? 'border-b-2 border-teal-700 font-semibold text-teal-800' : 'text-slate-600 hover:text-slate-900'}`}
        >
          Notices ({initialNotices.length})
        </button>
        <button
          onClick={() => setTab('templates')}
          className={`px-4 py-2 text-sm transition-colors ${tab === 'templates' ? 'border-b-2 border-teal-700 font-semibold text-teal-800' : 'text-slate-600 hover:text-slate-900'}`}
        >
          WhatsApp templates ({initialTemplates.length})
        </button>
      </div>
      {tab === 'notices' ? (
        <NoticeTab notices={initialNotices} />
      ) : (
        <TemplateTab templates={initialTemplates} />
      )}
    </div>
  );
}
