import { prisma } from '@/lib/prisma';
import { Prisma } from '@prisma/client';


export async function checkLowStockAlerts() {
  const lowStockProducts = await prisma.feedProduct.findMany({
    where: {
      lowStockThresholdKg: { not: null },
    },
    include: { farm: true },
  });

  const alertsToCreate: Prisma.AlertCreateManyInput[] = [];
  for (const product of lowStockProducts) {
    if (product.stockKg < (product.lowStockThresholdKg ?? 0)) {
      alertsToCreate.push({
        farmId: product.farmId,
        type: 'LOW_STOCK' as const,
        severity: 'WARNING',
        message: `Low stock: ${product.brand} ${product.name} (${product.pelletSizeMm}mm) — only ${product.stockKg}kg left.`,
      });
    }
  }

  if (alertsToCreate.length > 0) {
    await prisma.alert.createMany({ data: alertsToCreate });
  }

  return alertsToCreate.length;
}
