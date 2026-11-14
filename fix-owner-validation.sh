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
  git checkout -b fix/owner-validation
  echo "  ✓ Created branch fix/owner-validation"
elif [ "$CURRENT_BRANCH" != "fix/owner-validation" ]; then
  echo "✗ Switch to main."
  exit 1
fi

echo "▶ 1. Updating User Actions (Strict Owner Logic)"
cat > src/app/actions/admin-users.ts << 'EOF_USERS'
'use server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { formatPhone } from '@/lib/utils/phone';

async function requireOwner(): Promise<{ error: 'unauthorized' | 'forbidden' } | { userId: string, farmId: string }> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

export async function createUser(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  
  const p = z.object({ 
    name: z.string().min(1).max(120), 
    phone: z.string().min(6).max(20), 
    role: z.enum(['OWNER', 'MANAGER', 'FARM_HAND']), 
    pin: z.string().min(4).max(12), 
    siteId: z.string().optional().nullable(), 
    whatsappPhone: z.string().max(20).optional().nullable()
  }).safeParse(input);
  
  if (!p.success) return err('validation', p.error.issues[0].message);
  
  const formattedPhone = formatPhone(p.data.phone);
  if (!formattedPhone) return err('validation', 'Invalid phone number');
  
  // Validate: Non-Owners MUST have a site
  if (p.data.role !== 'OWNER') {
    if (!p.data.siteId) return err('validation', 'A Site is required for Managers and Farm Hands');
    const site = await prisma.site.findFirst({ where: { id: p.data.siteId, farmId: g.farmId } });
    if (!site) return err('not_found', 'Site not found in your farm');
  }

  try {
    const pinHash = await bcrypt.hash(p.data.pin, 10);
    
    // Build the user data object conditionally
    const userData: any = {
      farmId: g.farmId,
      name: p.data.name,
      phone: formattedPhone,
      role: p.data.role,
      pinHash,
      mustChangePin: true,
      whatsappPhone: p.data.whatsappPhone || null,
    };

    // Only assign a site if they are NOT an owner
    if (p.data.role !== 'OWNER') {
      userData.siteId = p.data.siteId;
    }

    const user = await prisma.user.create({ data: userData });
    
    // Assign site access
    if (p.data.role !== 'OWNER' && p.data.siteId) {
      await prisma.siteAccess.upsert({ 
        where: { userId_siteId: { userId: user.id, siteId: p.data.siteId } }, 
        update: {}, 
        create: { userId: user.id, siteId: p.data.siteId } 
      });
    }
    
    await audit('User', user.id, 'create', g.userId, null, { name: p.data.name, phone: formattedPhone, role: p.data.role });
    revalidatePath('/admin/users');
    return ok({ id: user.id });
  } catch (e: any) { 
    if (e.code === 'P2002') return err('conflict', 'Phone number already exists'); 
    return err('db_error', 'Internal error'); 
  }
}

export async function updateUser(input: { userId: string, name: string, siteId?: string | null, whatsappPhone?: string }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  
  const targetUser = await prisma.user.findUnique({ where: { id: input.userId, farmId: g.farmId } });
  if (!targetUser) return err('not_found', 'User not found');
  
  if (targetUser.role !== 'OWNER' && !input.siteId) {
    return err('validation', 'A Site is required for Managers and Farm Hands');
  }

  try {
    const updateData: any = { 
      name: input.name, 
      whatsappPhone: input.whatsappPhone || null 
    };
    
    if (targetUser.role !== 'OWNER') {
      updateData.siteId = input.siteId;
    }

    await prisma.user.update({ where: { id: input.userId, farmId: g.farmId }, data: updateData });
    
    if (targetUser.role !== 'OWNER' && input.siteId) {
      await prisma.siteAccess.deleteMany({ where: { userId: input.userId } });
      await prisma.siteAccess.create({ data: { userId: input.userId, siteId: input.siteId } });
    }
    
    await audit('User', input.userId, 'update_details', g.userId, null, input);
    revalidatePath('/admin/users');
    return ok({ id: input.userId });
  } catch (e: any) { 
    return err('db_error', 'Internal error'); 
  }
}

export async function toggleUserActive(input: { userId: string; active: boolean }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  if (input.userId === g.userId && !input.active) return err('forbidden', 'Cannot deactivate your own account');
  try {
    await prisma.user.update({ where: { id: input.userId, farmId: g.farmId }, data: { active: input.active } });
    await audit('User', input.userId, input.active ? 'activate' : 'deactivate', g.userId, null, null);
    revalidatePath('/admin/users');
    return ok({ id: input.userId });
  } catch (e: any) { return err('db_error', 'Internal error'); }
}

export async function deleteUser(userId: string): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  if (userId === g.userId) return err('forbidden', 'Cannot delete yourself');
  
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { _count: { select: { logs: true, checks: true, harvests: true, payments: true, memosSent: true } } } });
  if (!user || user.farmId !== g.farmId) return err('not_found', 'User not found');
  if (user._count.logs > 0 || user._count.checks > 0 || user._count.harvests > 0 || user._count.payments > 0 || user._count.memosSent > 0) {
    return err('conflict', 'Cannot delete a user with historical records. Deactivate them instead.');
  }

  try {
    await prisma.user.delete({ where: { id: userId } });
    await audit('User', userId, 'delete', g.userId, null, null);
    revalidatePath('/admin/users');
    return ok({ id: userId });
  } catch (e) { return err('db_error', 'Internal error'); }
}

export async function resetUserPin(input: { userId: string; newPin: string }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  const p = z.object({ userId: z.string(), newPin: z.string().min(4).max(12) }).safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  try {
    const pinHash = await bcrypt.hash(p.data.newPin, 10);
    await prisma.user.update({ where: { id: p.data.userId, farmId: g.farmId }, data: { pinHash, mustChangePin: true } });
    await audit('User', p.data.userId, 'reset_pin', g.userId, null, null);
    return ok({ id: p.data.userId });
  } catch (e: any) { return err('db_error', 'Internal error'); }
}

export async function changeUserRole(input: { userId: string, role: 'OWNER' | 'MANAGER' | 'FARM_HAND' }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  if (input.userId === g.userId) return err('forbidden', 'Cannot change your own role');
  
  try {
    const user = await prisma.user.findUnique({ where: { id: input.userId } });
    if (!user) return err('not_found', 'User not found');

    // If demoting an Owner to a site-based role, they need a site
    if (user.role === 'OWNER' && input.role !== 'OWNER' && !user.siteId) {
      return err('validation', 'Please edit the user and assign a site before changing their role from OWNER.');
    }

    await prisma.user.update({ where: { id: input.userId, farmId: g.farmId }, data: { role: input.role } });
    await audit('User', input.userId, 'change_role', g.userId, null, { role: input.role });
    revalidatePath('/admin/users');
    return ok({ id: input.userId });
  } catch (e: any) { return err('db_error', 'Internal error'); }
}
EOF_USERS

echo "▶ 2. Updating Users UI (Removing required attribute for Owner)"
cat > "src/app/(app)/admin/users/UsersClient.tsx" << 'EOF_USERCL'
'use client';
import { useState } from 'react';
import { createUser, toggleUserActive, resetUserPin, changeUserRole, updateUser, deleteUser } from '@/app/actions/admin-users';
import { useRouter } from 'next/navigation';

export function UsersClient({ users, sites, currentUserId }: { users: any[], sites: any[], currentUserId: string }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: '', phone: '', role: 'FARM_HAND', pin: '', siteId: sites[0]?.id || '', whatsappPhone: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const isOwnerRole = form.role === 'OWNER';

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    
    // Explicitly build payload without siteId if Owner
    const payload: any = {
      name: form.name,
      phone: form.phone,
      role: form.role,
      pin: form.pin,
      whatsappPhone: form.whatsappPhone || undefined
    };
    
    if (!isOwnerRole) {
      payload.siteId = form.siteId;
    }

    const res = await createUser(payload);
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { setForm({ name: '', phone: '', role: 'FARM_HAND', pin: '', siteId: sites[0]?.id, whatsappPhone: '' }); router.refresh(); }
  }

  async function handleEdit(u: any) {
    const name = prompt('Enter new name:', u.name); if (!name) return;
    
    let siteId = u.siteId;
    if (u.role !== 'OWNER') {
      siteId = prompt('Enter new Site ID:', u.siteId || ''); 
      if (!siteId) return;
    }
    
    const wa = prompt('Enter new WhatsApp number:', u.whatsappPhone || '');
    const res = await updateUser({ userId: u.id, name, siteId, whatsappPhone: wa || undefined });
    if (res.ok) router.refresh(); else alert(res.message);
  }

  async function handleDelete(userId: string) {
    if (!confirm('Are you sure? This only works if the user has no history.')) return;
    const res = await deleteUser(userId);
    if (res.ok) router.refresh(); else alert(res.message);
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleCreate} className="card p-5 space-y-3">
        <h2 className="font-semibold text-slate-900">Add New User</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          <input required placeholder="Full Name" value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input" />
          <input required placeholder="Phone Number" value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} className="input" />
          
          <select value={form.role} onChange={e => setForm({...form, role: e.target.value as any})} className="input">
            <option value="OWNER">OWNER</option>
            <option value="MANAGER">MANAGER</option>
            <option value="FARM_HAND">FARM_HAND</option>
          </select>
          
          <input required type="password" placeholder="Initial PIN" value={form.pin} onChange={e => setForm({...form, pin: e.target.value})} className="input" />
          
          {/* Site Selector - conditionally rendered and NOT required for Owners */}
          {!isOwnerRole ? (
            <select value={form.siteId} onChange={e => setForm({...form, siteId: e.target.value})} className="input" required>
              <option value="" disabled>Select a Site</option>
              {sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          ) : (
            <input disabled value="Farm-Wide (No Site Required)" className="input bg-slate-50 text-slate-500 italic" />
          )}

          <input placeholder="WhatsApp Number (optional)" value={form.whatsappPhone} onChange={e => setForm({...form, whatsappPhone: e.target.value})} className="input" />
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add User'}</button>
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>

      <div className="card overflow-hidden p-0">
        <table className="data-table">
          <thead><tr><th>Name</th><th>Phone</th><th>Role</th><th>Site</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
          <tbody>
            {users.map(u => {
              const isSelf = u.id === currentUserId;
              return (
                <tr key={u.id}>
                  <td className="font-medium text-slate-900">{u.name} {isSelf && <span className="text-xs text-teal-600">(You)</span>}</td>
                  <td>{u.phone}</td>
                  <td>
                    <select
                      defaultValue={u.role}
                      disabled={isSelf}
                      onChange={(e) => changeUserRole({ userId: u.id, role: e.target.value as any })}
                      className="bg-transparent text-sm font-medium border-none focus:ring-0 cursor-pointer hover:bg-slate-100 rounded p-1 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <option value="OWNER">OWNER</option>
                      <option value="MANAGER">MANAGER</option>
                      <option value="FARM_HAND">FARM_HAND</option>
                    </select>
                  </td>
                  <td>{u.role === 'OWNER' ? <span className="text-slate-400 italic">Farm-Wide</span> : u.siteCode}</td>
                  <td><span className={`badge ${u.active ? 'badge-success' : 'badge-danger'}`}>{u.active ? 'Active' : 'Inactive'}</span></td>
                  <td className="text-right space-x-2 whitespace-nowrap">
                    <button onClick={() => handleEdit(u)} className="text-xs text-sky-600 hover:underline">Edit</button>
                    {!isSelf && (
                      <>
                        <button onClick={() => toggleUserActive({ userId: u.id, active: !u.active })} className="text-xs text-amber-600 hover:underline">{u.active ? 'Deactivate' : 'Activate'}</button>
                        <button onClick={() => resetUserPin({ userId: u.id, newPin: prompt('Enter new PIN') || '' })} className="text-xs text-teal-600 hover:underline">Reset PIN</button>
                        <button onClick={() => handleDelete(u.id)} className="text-xs text-rose-600 hover:underline">Delete</button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
EOF_USERCL

echo ""
echo "▶ Running typecheck..."
if npm run typecheck; then
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✓ Owner Validation fixed and typecheck passed!"
  echo "════════════════════════════════════════════════════════"
  echo "  1. git add -A"
  echo "  2. git commit -m 'fix(admin): strict owner payload handling, remove required site field'"
  echo "  3. git push -u origin fix/owner-validation"
  echo ""
else
  echo "✗ typecheck FAILED"
  exit 1
fi