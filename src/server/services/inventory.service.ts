import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

export async function checkLowStockAlerts() {
  const lowStockProducts = await prisma.feedProduct.findMany({
    where: {
      lowStockThresholdKg: { not: null },
    },
  });

  const alertsToCreate: Prisma.AlertCreateManyInput[] = [];
  
  for (const product of lowStockProducts) {
    if (product.stockKg < (product.lowStockThresholdKg ?? 0)) {
      // One open alert per product: do not create a new one every night while it is still unacknowledged.
      const prefix = `Low stock: ${product.brand} ${product.name} (${product.pelletSizeMm}mm)`;
      const open = await prisma.alert.findFirst({
        where: { farmId: product.farmId, type: 'LOW_STOCK', acknowledgedAt: null, message: { startsWith: prefix } },
        select: { id: true },
      });
      if (open) continue;
      alertsToCreate.push({
        farmId: product.farmId,
        type: 'LOW_STOCK',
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
