import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  scope: vi.fn(),
  db: {
    memoMessage: { findUnique: vi.fn(), update: vi.fn() },
    memoThread: { findUnique: vi.fn(), delete: vi.fn() },
    whatsAppMessage: { deleteMany: vi.fn(), count: vi.fn() },
  },
  audit: vi.fn(),
}));
vi.mock('@/lib/sites', () => ({ getSessionScope: () => h.scope() }));
vi.mock('@/lib/prisma', () => ({ prisma: h.db }));
vi.mock('@/lib/audit', () => ({ audit: (...a: unknown[]) => h.audit(...a) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { deleteMemoMessage, deleteMemoThread } from './memos';
import { purgeWhatsAppLog } from './whatsapp-log';

const thread = { farmId: 'f', createdById: 'boss', targetRole: 'ALL', siteId: 's1', title: 'Handover' };
const msg = (o: Record<string, unknown> = {}) => ({ id: 'm1', threadId: 't1', fromUserId: 'hand', body: 'secret text', deletedAt: null, thread, ...o });
const as = (role: string, userId: string, siteIds = ['s1']) => h.scope.mockResolvedValue({ farmId: 'f', userId, role, siteIds });

beforeEach(() => { vi.clearAllMocks(); h.db.memoMessage.update.mockResolvedValue({}); h.db.memoThread.delete.mockResolvedValue({}); h.db.whatsAppMessage.deleteMany.mockResolvedValue({ count: 12 }); });

describe('deleteMemoMessage', () => {
  it('lets a farm hand remove their own message: text blanked, original kept in the audit log', async () => {
    as('FARM_HAND', 'hand'); h.db.memoMessage.findUnique.mockResolvedValue(msg());
    const r = await deleteMemoMessage('m1');
    expect(r.ok).toBe(true);
    expect(h.db.memoMessage.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ body: '', deletedById: 'hand', deletedAt: expect.any(Date) }) }));
    expect(h.audit).toHaveBeenCalledWith('MemoMessage', 'm1', 'delete', 'hand', expect.objectContaining({ body: 'secret text' }), null);
  });
  it('stops a farm hand removing someone else\'s message', async () => {
    as('FARM_HAND', 'other'); h.db.memoMessage.findUnique.mockResolvedValue(msg());
    expect(await deleteMemoMessage('m1')).toMatchObject({ ok: false, code: 'forbidden' });
    expect(h.db.memoMessage.update).not.toHaveBeenCalled();
  });
  it('lets a manager remove a farm hand\'s message', async () => {
    as('MANAGER', 'mgr'); h.db.memoMessage.findUnique.mockResolvedValue(msg());
    expect((await deleteMemoMessage('m1')).ok).toBe(true);
  });
  it('reports a message that is already removed', async () => {
    as('OWNER', 'o'); h.db.memoMessage.findUnique.mockResolvedValue(msg({ deletedAt: new Date() }));
    expect(await deleteMemoMessage('m1')).toMatchObject({ ok: false, code: 'conflict' });
  });
  it('hides a thread the person cannot see', async () => {
    as('FARM_HAND', 'hand', ['s9']); h.db.memoMessage.findUnique.mockResolvedValue(msg());
    expect(await deleteMemoMessage('m1')).toMatchObject({ ok: false, code: 'not_found' });
  });
});

describe('deleteMemoThread', () => {
  const t = { ...thread, id: 't1', messages: [{ fromUserId: 'hand', body: 'a', createdAt: new Date(), deletedAt: null }, { fromUserId: 'boss', body: 'gone', createdAt: new Date(), deletedAt: new Date() }] };
  it('lets the owner delete it and audits the title and live messages only', async () => {
    as('OWNER', 'o'); h.db.memoThread.findUnique.mockResolvedValue(t);
    expect((await deleteMemoThread('t1')).ok).toBe(true);
    expect(h.audit).toHaveBeenCalledWith('MemoThread', 't1', 'delete', 'o', expect.objectContaining({ title: 'Handover', messages: [expect.objectContaining({ body: 'a' })] }), null);
    expect(h.db.memoThread.delete).toHaveBeenCalledWith({ where: { id: 't1' } });
  });
  it('stops a farm hand deleting a thread they did not start', async () => {
    as('FARM_HAND', 'hand'); h.db.memoThread.findUnique.mockResolvedValue(t);
    expect(await deleteMemoThread('t1')).toMatchObject({ ok: false, code: 'forbidden' });
    expect(h.db.memoThread.delete).not.toHaveBeenCalled();
  });
});

describe('purgeWhatsAppLog', () => {
  it('is owner only', async () => {
    as('MANAGER', 'm'); expect(await purgeWhatsAppLog({ keepDays: 90 })).toMatchObject({ ok: false, code: 'forbidden' });
    expect(h.db.whatsAppMessage.deleteMany).not.toHaveBeenCalled();
  });
  it('refuses to keep fewer than 30 days', async () => {
    as('OWNER', 'o'); expect(await purgeWhatsAppLog({ keepDays: 7 })).toMatchObject({ ok: false, code: 'validation' });
    expect(h.db.whatsAppMessage.deleteMany).not.toHaveBeenCalled();
  });
  it('never deletes queued messages, only this farm\'s, and records the clean-up', async () => {
    as('OWNER', 'o');
    const r = await purgeWhatsAppLog({ keepDays: 90 });
    expect(r).toMatchObject({ ok: true, data: { removed: 12 } });
    const where = h.db.whatsAppMessage.deleteMany.mock.calls[0][0].where;
    expect(where.status.in).not.toContain('QUEUED');
    expect(where.user).toEqual({ farmId: 'f' });
    expect(h.audit).toHaveBeenCalledWith('WhatsAppMessage', 'f', 'purge_log', 'o', null, expect.objectContaining({ removed: 12, keepDays: 90 }));
  });
});
