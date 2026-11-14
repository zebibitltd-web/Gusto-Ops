#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Overwriting admin/page.tsx cleanly..."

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
    { href: '/admin/audit', title: 'Audit Log', desc: 'System-wide change history' },
    { href: '/admin/imports', title: 'Bulk Import', desc: 'CSV import for Buyers & Vendors' },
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

echo "✓ admin/page.tsx rewritten"
echo ""
echo "▶ Running typecheck..."
npm run typecheck