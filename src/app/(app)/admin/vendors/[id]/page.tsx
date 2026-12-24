import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { BackButton } from '@/app/components/ui/BackButton';

export default async function VendorDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role !== 'OWNER') redirect('/dashboard');

  const vendor = await prisma.vendor.findUnique({
    where: { id, farmId: scope.farmId },
    include: { inputs: { orderBy: { deliveryDate: 'desc' } } },
  });
  if (!vendor) notFound();

  const totalSpent = vendor.inputs.reduce((a, i) => a + i.totalAmount, 0);
  const outstanding = vendor.inputs.reduce((a, i) => a + (i.totalAmount - i.paidAmount), 0);

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <BackButton href={"/admin/vendors"} label="Vendors" />
      <div className="page-header">
        <div>
          <h1 className="page-title">{vendor.name}</h1>
          <p className="page-subtitle">{vendor.type.replace(/_/g, ' ')} · {vendor.phone || 'No phone'}</p>
        </div>
        <Link href="/admin/vendors" className="btn-secondary">Back to Vendors</Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat-card"><div className="stat-label">Total Purchases</div><div className="stat-value">₦{totalSpent.toLocaleString()}</div></div>
        <div className="stat-card"><div className="stat-label">Outstanding Balance</div><div className="stat-value text-rose-700">₦{outstanding.toLocaleString()}</div></div>
        <div className="stat-card"><div className="stat-label">Total Deliveries</div><div className="stat-value">{vendor.inputs.length}</div></div>
      </div>

      <section className="card p-5">
        <h2 className="font-semibold text-slate-900 mb-3">Purchase History</h2>
        <div className="overflow-x-auto w-full"><table className="data-table">
          <thead><tr><th>Date</th><th>Item</th><th>Qty</th><th className="text-right">Amount</th><th>Status</th></tr></thead>
          <tbody>
            {vendor.inputs.map(i => (
              <tr key={i.id}>
                <td>{new Date(i.deliveryDate).toLocaleDateString('en-GB')}</td>
                <td>{i.itemType} - {i.itemName}</td>
                <td>{i.quantity} {i.unit}</td>
                <td className="text-right">₦{i.totalAmount.toLocaleString()}</td>
                <td><span className={`badge ${i.paymentStatus === 'PAID' ? 'badge-success' : 'badge-warning'}`}>{i.paymentStatus}</span></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>
    </div>
  );
}
