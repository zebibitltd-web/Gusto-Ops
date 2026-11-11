import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default async function AdminDashboard() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (session.user.role !== 'OWNER') redirect('/dashboard');

  const [userCount, vendorCount, siteCount, pondCount, feedCount, noticeCount, batchCount, activeBatchCount] = await Promise.all([
    prisma.user.count({ where: { farmId: session.user.farmId } }),
    prisma.vendor.count({ where: { farmId: session.user.farmId, active: true } }),
    prisma.site.count({ where: { farmId: session.user.farmId, active: true } }),
    prisma.pond.count({ where: { site: { farmId: session.user.farmId } } }),
    prisma.feedProduct.count({ where: { farmId: session.user.farmId } }),
    prisma.notice.count({ where: { farmId: session.user.farmId, active: true } }),
    prisma.batch.count({ where: { pond: { site: { farmId: session.user.farmId } } } }),
    prisma.batch.count({ where: { pond: { site: { farmId: session.user.farmId } }, status: { in: ['ACTIVE', 'HARVESTING'] } } }),
  ]);

  const cards = [
    { href: '/admin/users', title: 'Users', desc: 'Create users, reset PINs, deactivate accounts', stat: `${userCount} ${userCount === 1 ? 'user' : 'users'}`, icon: '👥' },
    { href: '/admin/vendors', title: 'Vendors', desc: 'Supplier directory for inputs', stat: `${vendorCount} active`, icon: '🚚' },
    { href: '/admin/farms', title: 'Farms & Ponds', desc: 'Sites and pond layout', stat: `${siteCount} sites · ${pondCount} ponds`, icon: '🏞️' },
    { href: '/admin/feed-products', title: 'Feed products', desc: 'Catalog, cost, and stock levels', stat: `${feedCount} products`, icon: '🌾' },
    { href: '/admin/content', title: 'Content', desc: 'Notices and WhatsApp templates', stat: `${noticeCount} active notices`, icon: '📝' },
    { href: '/batches', title: 'Batches overview', desc: 'View all grow-out cycles', stat: `${activeBatchCount} active of ${batchCount} total`, icon: '🐟' },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Admin</h1>
          <p className="page-subtitle">Manage users, sites, vendors, feed catalog, and content</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {cards.map(c => (
          <Link
            key={c.href}
            href={c.href}
            className="card p-6 hover:shadow-md hover:-translate-y-0.5 transition-all group"
          >
            <div className="flex items-start justify-between mb-3">
              <div className="text-2xl">{c.icon}</div>
              <svg className="w-4 h-4 text-slate-400 group-hover:text-slate-600 group-hover:translate-x-0.5 transition-all" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </div>
            <div className="font-semibold text-slate-900 mb-1">{c.title}</div>
            <div className="text-xs text-slate-500 mb-3">{c.desc}</div>
            <div className="text-xs font-medium text-teal-700">{c.stat}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}
