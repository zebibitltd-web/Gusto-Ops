import { describe, it, expect, vi, beforeEach } from 'vitest';
const m = vi.hoisted(() => ({ prisma: { expense: { findUnique: vi.fn(), create: vi.fn() }, pond: { findUnique: vi.fn() } }, audit: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: m.prisma }));
vi.mock('@/lib/audit', () => ({ audit: m.audit }));
import { recordExpense } from './expense.service';

const scope = { userId: 'u1', farmId: 'f1', role: 'FARM_HAND', siteId: 's1', siteIds: ['s1'] };
const d = { category: 'Diesel', amount: 5000, date: '2026-12-30' };
beforeEach(() => { vi.clearAllMocks(); m.prisma.expense.findUnique.mockResolvedValue(null); m.prisma.expense.create.mockImplementation(async ({ data }: { data: object }) => ({ id: 'e1', ...data })); });

describe('recordExpense', () => {
  it('a farm hand expense is pending; a manager expense is approved', async () => {
    expect((await recordExpense(scope, d, 'k1')).status).toBe('PENDING');
    expect(m.prisma.expense.create.mock.calls[0][0].data.clientId).toBe('k1');
    const r = await recordExpense({ ...scope, role: 'MANAGER' }, d);
    expect(r.status).toBe('APPROVED'); expect(r.approvedById).toBe('u1');
  });
  it('the same key returns the first expense and creates nothing', async () => {
    m.prisma.expense.findUnique.mockResolvedValue({ id: 'old', recordedById: 'u1' });
    expect((await recordExpense(scope, d, 'k1')).id).toBe('old');
    expect(m.prisma.expense.create).not.toHaveBeenCalled();
  });
  it('another person cannot reuse the key', async () => {
    m.prisma.expense.findUnique.mockResolvedValue({ id: 'old', recordedById: 'other' });
    await expect(recordExpense(scope, d, 'k1')).rejects.toMatchObject({ status: 409 });
  });
  it('a race on the key returns the saved one', async () => {
    m.prisma.expense.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'won', recordedById: 'u1' });
    m.prisma.expense.create.mockRejectedValue(Object.assign(new Error('dup'), { code: 'P2002' }));
    expect((await recordExpense(scope, d, 'k1')).id).toBe('won');
  });
  it('rejects a future date, a wrong site and a wrong pond', async () => {
    await expect(recordExpense(scope, { ...d, date: '2099-01-01' })).rejects.toMatchObject({ status: 400 });
    await expect(recordExpense(scope, { ...d, siteId: 'zz' })).rejects.toMatchObject({ status: 403 });
    m.prisma.pond.findUnique.mockResolvedValue({ siteId: 'zz' });
    await expect(recordExpense(scope, { ...d, pondId: 'p1' })).rejects.toMatchObject({ status: 403 });
  });
  it('a pond expense is filed under that pond\'s site', async () => {
    m.prisma.pond.findUnique.mockResolvedValue({ siteId: 's1' });
    await recordExpense({ ...scope, siteIds: ['s1', 's2'], siteId: 's2' }, { ...d, pondId: 'p1' });
    expect(m.prisma.expense.create.mock.calls[0][0].data.siteId).toBe('s1');
  });
});
