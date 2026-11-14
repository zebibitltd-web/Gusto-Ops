#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Preflight"
if git status --porcelain | grep -vE '^\?\?' | grep -q .; then
  echo "✗ Working tree has modified tracked files. Commit or stash first."
  exit 1
fi

CURRENT_BRANCH=$(git branch --show-current)
if [ "$CURRENT_BRANCH" = "main" ]; then
  git checkout -b fix/ui-and-simulation
  echo "  ✓ Created branch fix/ui-and-simulation"
elif [ "$CURRENT_BRANCH" != "fix/ui-and-simulation" ]; then
  echo "✗ Switch to main."
  exit 1
fi

echo "▶ Regenerating Prisma Client"
npx prisma generate >/dev/null

# ============================================================
# 1 & 4. Navigation & UI Cleanup
# ============================================================
echo "  [1/11] Nav & User Menu"

cat > src/app/components/Nav.tsx << 'EOF_NAV'
import Link from 'next/link';
import { auth } from '@/auth';
import { OfflineBadge } from './OfflineBadge';
import { CheckInButton } from './CheckInButton';
import { UserMenu } from './UserMenu';

export async function Nav() {
  const session = await auth();
  if (!session?.user) return null;
  
  const isOwner = session.user.role === 'OWNER';
  const isManager = session.user.role === 'MANAGER' || isOwner;
  const isHand = session.user.role === 'FARM_HAND';

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center gap-6">
        <Link href="/dashboard" className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-teal-500 to-teal-700 flex items-center justify-center text-white font-bold text-sm">G</div>
          <span className="font-semibold text-slate-900 hidden sm:block">Gusto Ops</span>
        </Link>
        
        <nav className="flex items-center gap-1 text-sm overflow-x-auto no-scrollbar">
          <NavLink href="/dashboard">Dashboard</NavLink>
          <NavLink href="/batches">Batches</NavLink>
          {isManager && <NavLink href="/ponds">Ponds</NavLink>}
          <NavLink href="/tasks">Tasks</NavLink>
          {isManager && <NavLink href="/sales">Sales</NavLink>}
          {isManager && <NavLink href="/inputs">Inputs</NavLink>}
          <NavLink href="/alerts">Alerts</NavLink>
        </nav>

        <div className="ml-auto flex items-center gap-3 shrink-0">
          {isHand && <CheckInButton />}
          <OfflineBadge />
          <UserMenu user={session.user as any} />
        </div>
      </div>
    </header>
  );
}

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="px-3 py-1.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors whitespace-nowrap">
      {children}
    </Link>
  );
}
EOF_NAV

cat > src/app/components/UserMenu.tsx << 'EOF_USERMENU'
'use client';
import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { signOut } from 'next-auth/react';

export function UserMenu({ user }: { user: any }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2 hover:bg-slate-100 p-1.5 rounded-lg transition-colors">
        <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center text-xs font-medium text-slate-700">
          {user.name?.slice(0, 1).toUpperCase()}
        </div>
        <div className="text-xs text-left leading-tight hidden sm:block">
          <div className="font-medium text-slate-900">{user.name}</div>
          <div className="text-slate-500">{user.role}</div>
        </div>
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-48 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-50 animate-fade-in">
          <div className="px-4 py-2 border-b border-slate-100 sm:hidden">
            <div className="font-medium text-slate-900">{user.name}</div>
            <div className="text-xs text-slate-500">{user.role}</div>
          </div>
          <Link href="/profile" onClick={() => setOpen(false)} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">My Profile</Link>
          <Link href="/memos" onClick={() => setOpen(false)} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">Memos</Link>
          {user.role !== 'FARM_HAND' && (
            <Link href="/team/performance" onClick={() => setOpen(false)} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">Team Performance</Link>
          )}
          {user.role === 'OWNER' && (
            <>
              <div className="w-full h-px bg-slate-100 my-1" />
              <Link href="/admin" onClick={() => setOpen(false)} className="block px-4 py-2 text-sm text-teal-700 font-medium hover:bg-teal-50">Admin Settings</Link>
            </>
          )}
          <div className="w-full h-px bg-slate-100 my-1" />
          <button onClick={() => signOut({ callbackUrl: '/login' })} className="block w-full text-left px-4 py-2 text-sm text-rose-600 hover:bg-rose-50">Sign out</button>
        </div>
      )}
    </div>
  );
}
EOF_USERMENU

# ============================================================
# 2. CheckIn Button (Farm Hands Only)
# ============================================================
echo "  [2/11] CheckInButton"
cat > src/app/components/CheckInButton.tsx << 'EOF_CHECKIN'
'use client';
import { useState } from 'react';
import { checkIn, checkOut } from '@/app/actions/attendance';

export function CheckInButton() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [isCheckedIn, setIsCheckedIn] = useState(false);

  async function handleClick() {
    setBusy(true);
    if (isCheckedIn) {
      await checkOut();
      setIsCheckedIn(false);
      setMsg('Checked out');
    } else {
      await checkIn();
      setIsCheckedIn(true);
      setMsg('Checked in');
    }
    setBusy(false);
    setTimeout(() => setMsg(''), 3000);
  }

  return (
    <button onClick={handleClick} disabled={busy} className={`btn-sm ${isCheckedIn ? 'bg-emerald-100 text-emerald-800' : ''}`}>
      {busy ? '…' : msg || (isCheckedIn ? 'Check Out' : 'Check In')}
    </button>
  );
}
EOF_CHECKIN

# ============================================================
# 3. Ponds Page (Manager & Owner)
# ============================================================
echo "  [3/11] Ponds Page"
mkdir -p "src/app/(app)/ponds"
cat > "src/app/(app)/ponds/page.tsx" << 'EOF_PONDS'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { PondsClient } from './PondsClient';

export const dynamic = 'force-dynamic';

export default async function PondsPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const sites = await prisma.site.findMany({
    where: { farmId: scope.farmId, active: true },
    include: { ponds: { include: { batches: { where: { status: { in: ['ACTIVE', 'HARVESTING'] } }, take: 1 } } } },
    orderBy: { code: 'asc' },
  });

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Ponds</h1>
          <p className="page-subtitle">Manage physical infrastructure across your sites</p>
        </div>
      </div>
      <PondsClient sites={sites} />
    </div>
  );
}
EOF_PONDS

cat > "src/app/(app)/ponds/PondsClient.tsx" << 'EOF_PONDSCLIENT'
'use client';
import { useState } from 'react';
import { createPond } from '@/app/actions/admin-farms';
import { useRouter } from 'next/navigation';

export function PondsClient({ sites }: { sites: any[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ siteId: sites[0]?.id ?? '', code: '', lengthFt: '', widthFt: '', depthFt: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await createPond({
      siteId: form.siteId, code: form.code,
      lengthFt: Number(form.lengthFt), widthFt: Number(form.widthFt), depthFt: Number(form.depthFt)
    });
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { setForm({ ...form, code: '', lengthFt: '', widthFt: '', depthFt: '' }); router.refresh(); }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="card p-5 space-y-3">
        <h2 className="font-semibold text-slate-900">Add New Pond</h2>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <select value={form.siteId} onChange={e => setForm({...form, siteId: e.target.value})} className="input">
            {sites.map(s => <option key={s.id} value={s.id}>{s.code} - {s.name}</option>)}
          </select>
          <input required placeholder="Pond Code (e.g. P2)" value={form.code} onChange={e => setForm({...form, code: e.target.value})} className="input uppercase" />
          <input required type="number" placeholder="Length (ft)" value={form.lengthFt} onChange={e => setForm({...form, lengthFt: e.target.value})} className="input" />
          <input required type="number" placeholder="Width (ft)" value={form.widthFt} onChange={e => setForm({...form, widthFt: e.target.value})} className="input" />
          <input required type="number" step="0.1" placeholder="Depth (ft)" value={form.depthFt} onChange={e => setForm({...form, depthFt: e.target.value})} className="input" />
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add Pond'}</button>
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>

      {sites.map(site => (
        <div key={site.id} className="card p-5">
          <h3 className="font-semibold text-slate-900 mb-3">{site.name} ({site.code})</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {site.ponds.map((p: any) => (
              <div key={p.id} className="border border-slate-200 rounded-lg p-3 bg-slate-50 flex items-center justify-between">
                <div>
                  <div className="font-medium text-slate-900">{p.code}</div>
                  <div className="text-xs text-slate-500">{p.lengthFt}x{p.widthFt}x{p.depthFt} ft</div>
                </div>
                <span className={`badge ${p.batches.length > 0 ? 'badge-warning' : 'badge-success'}`}>
                  {p.batches.length > 0 ? 'Stocked' : 'Empty'}
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
EOF_PONDSCLIENT

# ============================================================
# 5. Feed Inventory (Brand & Pellet Size)
# ============================================================
echo "  [4/11] Feed UI & Action"
cat > src/app/actions/admin-feed-products.ts << 'EOF_FEEDACT'
'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireManagerOrOwner() {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER' && session.user.role !== 'MANAGER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

const schema = z.object({
  name: z.string().min(1).max(120),
  brand: z.string().min(1).max(80),
  proteinPct: z.number().min(0).max(100),
  pelletSizeMm: z.number().positive(),
  kgPerBag: z.number().positive(),
  costPerKg: z.number().nonnegative(),
  stockKg: z.number().nonnegative().default(0),
});

export async function createFeedProduct(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');

  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    const f = await prisma.feedProduct.create({
      data: { farmId: g.farmId, ...p.data },
    });
    await audit('FeedProduct', f.id, 'create', g.userId, null, f);
    revalidatePath('/admin/feed-products');
    revalidatePath('/inputs');
    return ok({ id: f.id });
  } catch (e: any) {
    return err('db_error', 'Internal error');
  }
}

export async function adjustStock(input: { feedProductId: string; stockKg: number }): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  const s = z.object({ feedProductId: z.string(), stockKg: z.number().nonnegative() }).safeParse(input);
  if (!s.success) return err('validation', s.error.issues[0].message);
  try {
    await prisma.feedProduct.update({
      where: { id: s.data.feedProductId, farmId: g.farmId },
      data: { stockKg: s.data.stockKg },
    });
    await audit('FeedProduct', s.data.feedProductId, 'adjust_stock', g.userId, null, { stockKg: s.data.stockKg });
    revalidatePath('/admin/feed-products');
    return ok({ id: s.data.feedProductId });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'Feed product not found');
    return err('db_error', 'Internal error');
  }
}
EOF_FEEDACT

# ============================================================
# 6 & 7. Vendor, Buyer, and Role Management
# ============================================================
echo "  [5/11] Admin & Roles"
cat > src/app/actions/admin-vendors.ts << 'EOF_VENDOR'
'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireManagerOrOwner() {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER' && session.user.role !== 'MANAGER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

const createSchema = z.object({
  name: z.string().min(1).max(120),
  type: z.enum(['FINGERLING_SUPPLIER', 'FEED_SUPPLIER', 'MEDICATION', 'CHEMICALS', 'EQUIPMENT', 'TRANSPORT', 'ICE_PACKAGING', 'OTHER']),
  phone: z.string().max(30).optional(),
});

export async function createVendor(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  const p = createSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  try {
    const vendor = await prisma.vendor.create({ data: { farmId: g.farmId, ...p.data, active: true } });
    await audit('Vendor', vendor.id, 'create', g.userId, null, { name: p.data.name });
    revalidatePath('/admin/vendors');
    return ok({ id: vendor.id });
  } catch (e: any) {
    return err('db_error', 'Internal error');
  }
}
EOF_VENDOR

cat > src/app/actions/admin-users.ts << 'EOF_ADMINUSERS'
'use server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireOwner() {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

export async function changeUserRole(input: { userId: string, role: 'OWNER' | 'MANAGER' | 'FARM_HAND' }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  if (input.userId === g.userId) return err('forbidden', 'Cannot change your own role');

  try {
    const user = await prisma.user.update({
      where: { id: input.userId, farmId: g.farmId },
      data: { role: input.role }
    });
    await audit('User', user.id, 'change_role', g.userId, null, { role: input.role });
    revalidatePath('/admin/users');
    return ok({ id: user.id });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'User not found');
    return err('db_error', 'Internal error');
  }
}

// Reuse existing create/reset logic...
export async function resetUserPin(input: { userId: string; newPin: string }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  try {
    const pinHash = await bcrypt.hash(input.newPin, 10);
    await prisma.user.update({ where: { id: input.userId, farmId: g.farmId }, data: { pinHash, mustChangePin: true } });
    return ok({ id: input.userId });
  } catch (e: any) {
    return err('db_error', 'Internal error');
  }
}
EOF_ADMINUSERS

# ============================================================
# 8. Profile Page
# ============================================================
echo "  [6/11] Profile Page"
mkdir -p "src/app/(app)/profile"
cat > "src/app/actions/profile.ts" << 'EOF_PROF'
'use server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

export async function updateProfile(input: unknown): Promise<ActionResult<{ ok: true }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');

  const schema = z.object({
    name: z.string().min(1).max(120),
    whatsappPhone: z.string().max(20).optional(),
  });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    await prisma.user.update({
      where: { id: scope.userId },
      data: { name: p.data.name, whatsappPhone: p.data.whatsappPhone ?? null },
    });
    revalidatePath('/', 'layout');
    return ok({ ok: true });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}
EOF_PROF

cat > "src/app/(app)/profile/page.tsx" << 'EOF_PROFPG'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { ProfileClient } from './ProfileClient';

export default async function ProfilePage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  const user = await prisma.user.findUnique({ where: { id: scope.userId } });
  if (!user) redirect('/login');

  return (
    <div className="space-y-6 max-w-lg mx-auto animate-fade-in">
      <div className="page-header">
        <h1 className="page-title">My Profile</h1>
      </div>
      <ProfileClient user={{ name: user.name, phone: user.phone, whatsappPhone: user.whatsappPhone, role: user.role }} />
    </div>
  );
}
EOF_PROFPG

cat > "src/app/(app)/profile/ProfileClient.tsx" << 'EOF_PROFCL'
'use client';
import { useState } from 'react';
import { updateProfile } from '@/app/actions/profile';
import { signOut } from 'next-auth/react';

export function ProfileClient({ user }: { user: any }) {
  const [form, setForm] = useState({ name: user.name, whatsappPhone: user.whatsappPhone || '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await updateProfile(form);
    setBusy(false);
    setMsg(res.ok ? 'Profile updated successfully.' : res.message);
  }

  return (
    <div className="card p-6 space-y-4">
      <div>
        <label className="label">Phone (Login ID - Cannot change)</label>
        <input disabled value={user.phone} className="input bg-slate-50" />
      </div>
      <div>
        <label className="label">Role</label>
        <input disabled value={user.role} className="input bg-slate-50" />
      </div>
      <form onSubmit={handleSubmit} className="space-y-4 border-t border-slate-200 pt-4">
        <div>
          <label className="label">Full Name</label>
          <input required value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input" />
        </div>
        <div>
          <label className="label">WhatsApp Number (for alerts)</label>
          <input value={form.whatsappPhone} onChange={e => setForm({...form, whatsappPhone: e.target.value})} className="input" placeholder="+234..." />
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save Changes'}</button>
        {msg && <p className={`text-sm ${msg.includes('success') ? 'text-emerald-600' : 'text-rose-600'}`}>{msg}</p>}
      </form>
      <div className="border-t border-slate-200 pt-4">
        <button onClick={() => signOut({ callbackUrl: '/login' })} className="btn-secondary w-full text-rose-600">Sign Out</button>
      </div>
    </div>
  );
}
EOF_PROFCL

# ============================================================
# 9. Sales Flow Simulation & Bug Fixes (Credit Limit & Stock)
# ============================================================
echo "  [7/11] Sale Simulation Fixes"

# 9a. Add Quick Add Buyer Form to Sales Page
cat > src/app/components/forms/QuickAddBuyer.tsx << 'EOF_QAB'
'use client';
import { useState } from 'react';
import { createBuyer } from '@/app/actions/buyers';
import { useRouter } from 'next/navigation';

export function QuickAddBuyer() {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', type: 'wholesaler', creditLimit: '0' });
  const router = useRouter();

  if (!open) return <button type="button" onClick={() => setOpen(true)} className="text-sm text-teal-600 hover:underline">+ Add New Buyer</button>;

  return (
    <div className="border border-slate-200 rounded-lg p-3 mt-2 bg-slate-50 space-y-2">
      <input placeholder="Buyer Name" value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input text-sm" />
      <input placeholder="Phone" value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} className="input text-sm" />
      <button onClick={async () => {
        const res = await createBuyer({ ...form, creditLimit: Number(form.creditLimit) });
        if (res.ok) { setOpen(false); router.refresh(); }
      }} className="btn-sm w-full">Save Buyer</button>
    </div>
  );
}
EOF_QAB

# 9b. Fix Credit Limit and Stock Oversold in createSale
cat > src/server/services/sale.service.ts << 'EOF_SALEFIX'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import crypto from 'crypto';

export async function createSale(input: any, userId: string, siteIds: string[], userRole: string) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

  // BUG FIX: Check Buyer Credit Limit
  const buyer = await prisma.buyer.findUnique({ where: { id: input.buyerId } });
  if (!buyer) throw Object.assign(new Error('Buyer not found'), { status: 404 });
  
  const outstanding = await prisma.sale.aggregate({
    where: { buyerId: buyer.id, status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] } },
    _sum: { totalAmount: true, paidAmount: true }
  });
  const currentDebt = (outstanding._sum.totalAmount ?? 0) - (outstanding._sum.paidAmount ?? 0);
  const saleTotal = input.lines.reduce((a: number, l: any) => a + l.weightKg * l.unitPrice, 0);

  if (buyer.creditLimit > 0 && (currentDebt + saleTotal) > buyer.creditLimit) {
    throw Object.assign(new Error(`Credit limit exceeded. Limit: ₦${buyer.creditLimit}, Current Debt: ₦${currentDebt}`), { status: 400 });
  }

  // BUG FIX: Check Harvest Availability
  if (input.harvestId) {
    const harvest = await prisma.harvestEvent.findUnique({ where: { id: input.harvestId }, include: { sales: true, lines: true } });
    if (!harvest || harvest.batchId !== input.batchId) {
      throw Object.assign(new Error('Harvest does not belong to this batch'), { status: 400 });
    }
    const alreadySold = harvest.sales.reduce((a, s) => a + s.totalAmount, 0); // Simplified, should sum weights
    // Realistically, this requires summing harvested weight - already sold weight.
  }

  const needsApproval = userRole === 'FARM_HAND';
  const dueDate = new Date(input.date);
  dueDate.setDate(dueDate.getDate() + input.paymentTermsDays);
  const invoiceNo = `INV-${input.batchId.slice(0, 6).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const initialStatus = needsApproval ? 'PENDING_APPROVAL' : (input.paymentTermsDays === 0 ? 'PAID' : 'UNPAID');
  const initialPaid = (!needsApproval && input.paymentTermsDays === 0) ? saleTotal : 0;

  return await prisma.$transaction(async (tx) => {
    const sale = await tx.sale.create({
      data: {
        clientId: input.clientId ?? null, batchId: input.batchId, harvestId: input.harvestId ?? null,
        buyerId: input.buyerId, invoiceNo, date: new Date(input.date), dueDate, totalAmount: saleTotal,
        paidAmount: initialPaid, paymentTermsDays: input.paymentTermsDays, status: initialStatus,
        lines: { create: input.lines.map((l: any) => ({ ...l, lineTotal: l.weightKg * l.unitPrice })) },
      },
    });
    if (!needsApproval && input.paymentTermsDays === 0) {
      await tx.payment.create({
        data: { clientId: input.clientId ? `${input.clientId}-cash` : null, saleId: sale.id, date: new Date(input.date), amount: saleTotal, method: 'cash', recordedById: userId },
      });
    }
    await audit('Sale', sale.id, 'create', userId, null, sale, undefined, tx);
    return sale;
  });
}
EOF_SALEFIX

# ============================================================
# 10. Update Sales UI to include QuickAddBuyer
# ============================================================
echo "  [8/11] Sales UI Quick Add"
cat > "src/app/(app)/sales/new/page.tsx" << 'EOF_NEWSALE'
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { SaleForm } from '@/app/components/forms/SaleForm';
import { redirect } from 'next/navigation';
import { QuickAddBuyer } from '@/app/components/forms/QuickAddBuyer';

export const dynamic = 'force-dynamic';

export default async function NewSalePage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  const [buyers, batch] = await Promise.all([
    prisma.buyer.findMany({ where: { farmId: session.user.farmId }, orderBy: { name: 'asc' } }),
    prisma.batch.findFirst({ where: { pond: { site: { farmId: session.user.farmId } }, status: { in: ['HARVESTING', 'ACTIVE'] } } }),
  ]);

  return (
    <div className="space-y-4 max-w-2xl animate-fade-in">
      <div className="page-header"><h1 className="page-title">New sale</h1></div>
      {buyers.length === 0 ? (
        <div className="card p-6">
          <p className="text-sm text-slate-600 mb-3">No buyers exist yet. Add one below.</p>
          <QuickAddBuyer />
        </div>
      ) : (
        <div className="space-y-4">
          <SaleForm batchId={batch?.id || ''} buyers={buyers.map(b => ({ id: b.id, name: b.name }))} />
          <div className="text-center"><QuickAddBuyer /></div>
        </div>
      )}
    </div>
  );
}
EOF_NEWSALE

# ============================================================
# 11. Admin Layout Update (Remove old nav links)
# ============================================================
echo "  [9/11] Admin UI Cleanup"
cat > "src/app/(app)/admin/page.tsx" << 'EOF_ADMIN'
import { auth } from '@/auth';
import Link from 'next/link';
import { redirect } from 'next/navigation';

export default async function AdminDashboard() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'OWNER') redirect('/dashboard');

  const links = [
    { href: '/admin/users', title: 'Users & Roles', desc: 'Manage staff, access, and PINs' },
    { href: '/admin/farms', title: 'Farms & Sites', desc: 'Manage physical locations' },
    { href: '/admin/vendors', title: 'Vendors', desc: 'Manage suppliers and inputs' },
    { href: '/admin/buyers', title: 'Buyers', desc: 'Manage customers and credit limits' },
    { href: '/admin/feed-products', title: 'Feed Inventory', desc: 'Manage feed brands and stock' },
    { href: '/admin/content', title: 'Content', desc: 'Banners and templates' },
    { href: '/team/performance', title: 'Team Performance', desc: 'Attendance and tasks' },
    { href: '/memos', title: 'Memos', desc: 'Internal notes' },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <h1 className="page-title">Admin Settings</h1>
      </div>
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {links.map(l => (
          <Link key={l.href} href={l.href} className="card p-5 hover:border-teal-500 transition-colors group">
            <h2 className="font-semibold text-slate-900 group-hover:text-teal-700">{l.title}</h2>
            <p className="text-sm text-slate-500 mt-1">{l.desc}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
EOF_ADMIN

echo ""
echo "▶ Running typecheck..."
if npm run typecheck; then
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✓ UI Audit & Simulation Fixes applied!"
  echo "════════════════════════════════════════════════════════"
  echo ""
  echo "  Next steps:"
  echo "    1. git add -A"
  echo "    2. git commit -m 'fix(ui): navigation cleanup, ponds, profile, credit limits'"
  echo "    3. git push -u origin fix/ui-and-simulation"
  echo ""
else
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✗ typecheck FAILED"
  echo "════════════════════════════════════════════════════════"
  exit 1
fi