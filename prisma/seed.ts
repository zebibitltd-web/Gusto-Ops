import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== '1') {
    console.error('Refusing to seed in production. Set ALLOW_PROD_SEED=1 to override.');
    process.exit(1);
  }

  const farm = await prisma.farm.upsert({
    where: { id: 'farm-gusto' },
    update: {},
    create: { id: 'farm-gusto', name: 'Gusto Farm', location: 'Lagos, Nigeria' },
  });

  const site = await prisma.site.upsert({
    where: { farmId_code: { farmId: farm.id, code: 'MAIN' } },
    update: {},
    create: { farmId: farm.id, code: 'MAIN', name: 'Main Site', active: true },
  });

  const pinHash = await bcrypt.hash('123456', 10);
  const users = [
    { phone: '+2348000000001', name: 'Gusto Owner', role: 'OWNER' as const },
    { phone: '+2348000000002', name: 'Farm Manager', role: 'MANAGER' as const },
    { phone: '+2348000000003', name: 'Farm Hand', role: 'FARM_HAND' as const },
  ];
  for (const u of users) {
    const user = await prisma.user.upsert({
      where: { phone: u.phone },
      update: {},
      create: {
        farmId: farm.id, siteId: site.id, name: u.name, phone: u.phone,
        role: u.role, pinHash, mustChangePin: true,
      },
    });
    if (u.role !== 'OWNER') {
      await prisma.siteAccess.upsert({
        where: { userId_siteId: { userId: user.id, siteId: site.id } },
        update: {},
        create: { userId: user.id, siteId: site.id },
      });
    }
  }

  const pond = await prisma.pond.upsert({
    where: { siteId_code: { siteId: site.id, code: 'P1' } },
    update: {},
    create: {
      siteId: site.id, code: 'P1',
      lengthFt: 17, widthFt: 7, depthFt: 2.5,
      surfaceM2: 17 * 7 * 0.092903,
      volumeM3: 17 * 7 * 2.5 * 0.0283168,
    },
  });

  const existingBatch = await prisma.batch.findFirst({ where: { pondId: pond.id } });
  if (!existingBatch) {
    const batch = await prisma.batch.create({
      data: {
        pondId: pond.id, stockingDate: new Date(),
        fingerlingsStocked: 800, avgStartWeightG: 60,
        feedBrand: 'Blue Crown', proteinPct: 45,
      },
    });
    const weighDays = [14, 28, 42, 56, 70, 84, 98, 112, 126, 133];
    for (const d of weighDays) {
      const dueAt = new Date(batch.stockingDate.getTime() + d * 86400000);
      await prisma.task.create({
        data: {
          siteId: site.id, pondId: pond.id, batchId: batch.id,
          title: `Weigh 20 fish — Day ${d}`,
          description: 'Sample 20 fish. Record individual weights.',
          type: 'WEIGH', dueAt,
        },
      });
    }
  }

  const vendorData = [
    { id: 'vendor-fingerling', name: 'Hatchery A', type: 'FINGERLING_SUPPLIER' as const },
    { id: 'vendor-feed', name: 'Feed Depot Lagos', type: 'FEED_SUPPLIER' as const },
    { id: 'vendor-med', name: 'AquaVet', type: 'MEDICATION' as const },
  ];
  for (const v of vendorData) {
    await prisma.vendor.upsert({
      where: { id: v.id },
      update: {},
      create: { ...v, farmId: farm.id, siteId: site.id, active: true },
    });
  }

  await prisma.feedProduct.upsert({
    where: { id: 'seed-feed-1' },
    update: {},
    create: { id: 'seed-feed-1', farmId: farm.id, name: 'Blue Crown 3mm', proteinPct: 45, kgPerBag: 15, costPerKg: 1200, stockKg: 300 },
  });
  await prisma.feedProduct.upsert({
    where: { id: 'seed-feed-2' },
    update: {},
    create: { id: 'seed-feed-2', farmId: farm.id, name: 'Blue Crown 4mm', proteinPct: 45, kgPerBag: 15, costPerKg: 1200, stockKg: 200 },
  });

  await prisma.buyer.upsert({
    where: { id: 'seed-buyer-1' },
    update: {},
    create: { id: 'seed-buyer-1', farmId: farm.id, name: 'Lagos Wholesale', type: 'wholesaler', creditLimit: 500000, phone: '+2348011111111' },
  });
  await prisma.buyer.upsert({
    where: { id: 'seed-buyer-2' },
    update: {},
    create: { id: 'seed-buyer-2', farmId: farm.id, name: 'Ikeja Retail', type: 'retailer', creditLimit: 200000, phone: '+2348022222222' },
  });

  const templates = [
    { key: 'critical_alert', body: 'Alert on {{pond}}: {{type}} - {{value}}. Action: {{action}}' },
    { key: 'missed_log', body: 'Reminder: {{pond}} {{meal}} log not submitted.' },
    { key: 'daily_digest', body: 'Daily digest - {{pond}} - Day {{day}} - Feed {{feed}} - FCR {{fcr}}' },
    { key: 'overdue_invoice', body: 'Invoice overdue: {{buyer}} owes for {{days}} days.' },
    { key: 'biomass_gap', body: 'Harvest gap on {{pond}}: expected {{expected}} kg, actual {{actual}} kg' },
  ];
  for (const t of templates) {
    await prisma.messageTemplate.upsert({
      where: { farmId_key_channel: { farmId: farm.id, key: t.key, channel: 'whatsapp' } },
      update: {},
      create: { farmId: farm.id, key: t.key, channel: 'whatsapp', body: t.body, enabled: true, approved: false },
    });
  }

  await prisma.notice.upsert({
    where: { id: 'seed-welcome' },
    update: {},
    create: {
      id: 'seed-welcome', farmId: farm.id, type: 'DASHBOARD_BANNER',
      title: 'Welcome to Gusto Ops',
      body: 'Log both meals daily. Alert the manager if any fish behave unusually.',
      audience: 'ALL', active: true, createdById: 'system',
    },
  });

  console.log('Seed complete.');
  console.log('  Login: +2348000000001 / PIN 123456');
}

main().catch(e => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
