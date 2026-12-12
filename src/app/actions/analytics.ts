'use server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';

export async function getFarmAnalytics(targetSiteId?: string) {
  const scope = await getSessionScope();
  if (!scope) return null;
  if (scope.role === 'FARM_HAND') throw new Error('Unauthorized');

  // Determine which sites to query
  const siteIds = targetSiteId && scope.siteIds.includes(targetSiteId) ? [targetSiteId] : scope.siteIds;

  const [sales, expenses, inputs, batches, harvests] = await Promise.all([
    // Sales: Batch belongs to site OR Referral belongs to site
    prisma.sale.aggregate({ 
      where: { 
        status: { notIn: ['PENDING_APPROVAL', 'REJECTED'] },
        OR: [
          { batch: { pond: { site: { id: { in: siteIds } } } } },
          { referralSiteId: { in: siteIds } }
        ]
      }, 
      _sum: { totalAmount: true, paidAmount: true } 
    }),
    
    // Expenses: Site is in the list OR it's Farm-wide (siteId null)
    prisma.expense.aggregate({ 
      where: { 
        farmId: scope.farmId, 
        status: 'APPROVED',
        OR: [
          { siteId: { in: siteIds } },
          { siteId: null } // Include farm-wide expenses
        ]
      }, 
      _sum: { amount: true } 
    }),
    
    // Inputs: Strictly by site
    prisma.inputReceipt.aggregate({ 
      where: { site: { id: { in: siteIds } } }, 
      _sum: { totalAmount: true } 
    }),
    
    // Batches: Strictly by site
    prisma.batch.findMany({ 
      where: { pond: { site: { id: { in: siteIds } } }, status: { in: ['CLOSED', 'ARCHIVED'] } }, 
      include: { closeOut: true } 
    }),
    
    // Harvests: Strictly by site
    prisma.harvestEvent.aggregate({ 
      where: { batch: { pond: { site: { id: { in: siteIds } } } } }, 
      _sum: { liveWeightKg: true, fishCount: true } 
    }),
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
