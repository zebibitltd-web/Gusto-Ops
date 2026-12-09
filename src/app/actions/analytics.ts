'use server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';

export async function getFarmAnalytics() {
  const scope = await getSessionScope();
  if (!scope) return null;
  if (scope.role === 'FARM_HAND') throw new Error('Unauthorized');

  const [sales, expenses, inputs, batches, harvests] = await Promise.all([
    
    prisma.sale.aggregate({ 
      where: { 
        status: { not: 'PENDING_APPROVAL' },
        OR: [
          { batch: { pond: { site: { id: { in: scope.siteIds } } } } },
          { referralSite: { id: { in: scope.siteIds } } }
        ]
      }, 
      _sum: { totalAmount: true, paidAmount: true } 
    }),

    prisma.expense.aggregate({ where: { farmId: scope.farmId, status: 'APPROVED' }, _sum: { amount: true } }),
    prisma.inputReceipt.aggregate({ where: { site: { id: { in: scope.siteIds } } }, _sum: { totalAmount: true } }),
    prisma.batch.findMany({ where: { pond: { site: { id: { in: scope.siteIds } } }, status: { in: ['CLOSED', 'ARCHIVED'] } }, include: { closeOut: true } }),
    prisma.harvestEvent.aggregate({ where: { batch: { pond: { site: { id: { in: scope.siteIds } } } } }, _sum: { liveWeightKg: true, fishCount: true } }),
  ]);

  const totalRevenue = sales._sum.totalAmount ?? 0;
  const totalExpenses = (expenses._sum.amount ?? 0) + (inputs._sum.totalAmount ?? 0);
  const netProfit = totalRevenue - totalExpenses;

  const closedBatches = batches.filter(b => b.closeOut);
  const avgFcr = closedBatches.length ? closedBatches.reduce((a, b) => a + b.closeOut!.finalFcr, 0) / closedBatches.length : 0;
  const avgSurvival = closedBatches.length ? closedBatches.reduce((a, b) => a + b.closeOut!.finalSurvivalPct, 0) / closedBatches.length : 0;
  
  const totalHarvestedKg = harvests._sum.liveWeightKg ?? 0;
  const avgCostPerKg = totalHarvestedKg > 0 ? totalExpenses / totalHarvestedKg : 0;
  const totalFishHarvested = harvests._sum.fishCount ?? 0;

  return {
    revenue: totalRevenue,
    expenses: totalExpenses,
    profit: netProfit,
    avgFcr,
    avgSurvival,
    avgCostPerKg,
    totalHarvestedKg,
    totalFishHarvested,
    closedBatchCount: closedBatches.length
  };
}
