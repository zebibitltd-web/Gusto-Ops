import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { SaleType } from '@prisma/client';
import { appError } from '@/lib/api-error';
import { checkSaleStock, isLikelyDuplicateSale, isLikelyDuplicatePayment, checkHarvestCount, creditCheck, harvestWeightCheck } from '@/lib/finance/sale-guards';
import { paymentDateProblem } from '@/lib/finance/payment-date';
import { allocatePayment } from '@/lib/finance/allocate-payment';
import { canReversePayment, reasonOk, remainingPaid, saleAfterReversal, type SaleStatus } from '@/lib/finance/payment-reversal';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { round2, lineAmount, sumAmounts, formatInvoiceNo } from '@/lib/finance/money';
import { planJuvenileSale, JUVENILE_GRADE } from '@/lib/finance/juvenile-sale';
import { watDateKey } from '@/lib/utils/date';
import { getBatchFeedState } from './batch-state.service';
import { resolveFishCount, ESTIMATED_COUNT_NOTE } from './fish-count';

export interface SaleInput {
  clientId?: string;
  saleType: SaleType;
  batchId?: string;
  referralSiteId?: string;
  brokerageFee?: number;
  buyerId: string; 
  harvestId?: string;
  date: string; 
  paymentTermsDays: number;
  /** Priced per kg by default. A line with priceBasis FISH is priced per fish (see `juvenile`). */
  lines: { gradeCode: string; weightKg: number; unitPrice: number; priceBasis?: 'KG' | 'FISH'; fishCount?: number }[];
  /** The user confirmed this is a different sale from a similar one already recorded. */
  confirmDuplicate?: boolean;
  /** The person confirmed the average fish weight of a pond-side sale, although it is far from the latest weigh-in. */
  confirmWeight?: boolean;
  /** Manager/owner reason for selling more than the recorded harvest (e.g. harvest not yet entered). */
  oversellReason?: string;
  /**
   * Pond-side sale: the fish are sold straight from the pond, so a PARTIAL harvest for exactly this weight is
   * recorded together with the sale (managers and owners only). Removes the need to enter the harvest first.
   */
  pondSide?: { fishCount?: number; harvestMortalityCount?: number };
  /**
   * Juveniles sold by count, from a nursery batch (managers and owners only). Records one per-fish line and a partial harvest
   * of exactly those fish, so they leave the pond's headcount. Use instead of `lines`.
   */
  juvenile?: { fishCount: number; avgWeightG: number; pricePerFish: number; harvestMortalityCount?: number };
}

const lineOf = (l: { weightKg: number; unitPrice: number; priceBasis?: string; fishCount?: number }) =>
  l.priceBasis === 'FISH' ? lineAmount(l.fishCount ?? 0, l.unitPrice) : lineAmount(l.weightKg, l.unitPrice);

export async function createSale(input: SaleInput, userId: string, siteIds: string[], userRole: string) {
  let pondFish: { count: number; estimated: boolean } | null = null;

  // Juveniles by count become one per-fish line, recorded with a partial harvest of exactly those fish.
  let lines = input.lines;
  let ps = input.pondSide;
  let juvenileKgPrice = 0;
  if (input.juvenile) {
    if (input.saleType !== 'OWN_FARM') throw Object.assign(new Error('Juvenile sales are for own-farm sales only'), { status: 400 });
    if (userRole === 'FARM_HAND') throw Object.assign(new Error('Ask a manager or the owner to record a juvenile sale.'), { status: 403 });
    if (input.pondSide || input.harvestId || input.lines.length > 0) throw Object.assign(new Error('A juvenile sale is priced by count. Do not add weight lines, a harvest or a pond-side sale to it.'), { status: 400 });
    const plan = planJuvenileSale(input.juvenile);
    if (!plan.ok) throw Object.assign(new Error(plan.message), { status: 400 });
    lines = [{ gradeCode: JUVENILE_GRADE, weightKg: plan.weightKg, unitPrice: plan.pricePerFish, priceBasis: 'FISH', fishCount: plan.fishCount }];
    ps = { fishCount: plan.fishCount, harvestMortalityCount: input.juvenile.harvestMortalityCount };
    juvenileKgPrice = plan.pricePerKgEquivalent;
  } else if (input.lines.length === 0) {
    throw Object.assign(new Error('Add at least one sale line.'), { status: 400 });
  }
  // 1. Validate Batch for Own Farm sales
  if (ps && input.saleType !== 'OWN_FARM') throw Object.assign(new Error('Pond-side harvest sales are for own-farm sales only'), { status: 400 });
  if (ps && userRole === 'FARM_HAND') throw Object.assign(new Error('Ask a manager or the owner to record a pond-side sale.'), { status: 403 });

  if (input.saleType === 'OWN_FARM') {
    if (!input.batchId) throw Object.assign(new Error('Batch is required for own farm sales'), { status: 400 });
    
    const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: { include: { site: true } } } });
    if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
    if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

    if (input.juvenile && batch.stage !== 'NURSERY') throw Object.assign(new Error('Juveniles are sold from a nursery batch. Sell grow-out fish by weight.'), { status: 400 });

    if (ps) {
      if (input.harvestId) throw Object.assign(new Error('Choose either an existing harvest or a pond-side sale, not both.'), { status: 400 });
      if (batch.status === 'CLOSED' || batch.status === 'ARCHIVED') throw Object.assign(new Error('This batch is closed and no longer accepts new records.'), { status: 409 });
      const kgNow = lines.reduce((a, l) => a + l.weightKg, 0);
      const fc = input.juvenile ? { count: input.juvenile.fishCount, estimated: false } : await resolveFishCount(input.batchId, kgNow, ps.fishCount);
      pondFish = fc;
      if (!fc.estimated && !input.confirmWeight) {
        const st = await getBatchFeedState(input.batchId).catch(() => null);
        const w = harvestWeightCheck((kgNow * 1000) / Math.max(fc.count, 1), st?.weight.weightG ?? null, 'PARTIAL');
        if (!w.ok) throw appError(409, 'WEIGHT_CHECK', w.message ?? 'Check the fish count and weight.');
      }
      if (!fc.estimated && !input.confirmDuplicate) {
        const baseline = await getBatchBaseline(input.batchId);
        if (baseline) {
          const c = checkHarvestCount(baseline.survivors, fc.count, ps.harvestMortalityCount ?? 0);
          if (!c.ok) throw appError(409, 'OVERCOUNT', c.message ?? 'Fish count is higher than the fish remaining.');
        }
      }
    }

    if (input.harvestId) {
      const harvest = await prisma.harvestEvent.findUnique({ where: { id: input.harvestId }, select: { batchId: true } });
      if (!harvest || harvest.batchId !== input.batchId) {
        throw Object.assign(new Error('Harvest does not belong to this batch'), { status: 400 });
      }
    }
  } else {
    // 2. Validate Referral Site for Aggregated/Brokered sales
    if (input.referralSiteId) {
      const site = await prisma.site.findUnique({ where: { id: input.referralSiteId } });
      if (!site || !siteIds.includes(site.id)) throw Object.assign(new Error('Invalid referral site'), { status: 403 });
    }
  }

  // 3. Buyer Check
  const buyer = await prisma.buyer.findUnique({ where: { id: input.buyerId } });
  if (!buyer) throw Object.assign(new Error('Buyer not found'), { status: 404 });
  // The buyer must belong to the same farm as the sites being sold from (no cross-farm buyers).
  const saleSite = await prisma.site.findFirst({
    where: { id: { in: input.saleType === 'OWN_FARM' ? siteIds.filter(Boolean) : (input.referralSiteId ? [input.referralSiteId] : siteIds) } },
    select: { farmId: true },
  });
  if (saleSite && saleSite.farmId !== buyer.farmId) throw Object.assign(new Error('Buyer not found'), { status: 404 });

  if (input.clientId) {
    const existing = await prisma.sale.findUnique({ where: { clientId: input.clientId } });
    if (existing) return existing;
  }

  // 4. Setup totals and dates
  const total = sumAmounts(lines.map(lineOf));
  const dueDate = new Date(input.date);
  dueDate.setDate(dueDate.getDate() + input.paymentTermsDays);

  const needsApproval = userRole === 'FARM_HAND';
  const initialStatus = needsApproval ? 'PENDING_APPROVAL' : (input.paymentTermsDays === 0 ? 'PAID' : 'UNPAID');
  const initialPaid = (!needsApproval && input.paymentTermsDays === 0) ? total : 0;

  try {
    return await prisma.$transaction(async (tx) => {
      const scopeFilter = input.saleType === 'OWN_FARM' ? { batchId: input.batchId } : { referralSiteId: input.referralSiteId };

      // Serialise sales of the same batch so two people saving at once cannot both pass the stock check.
      if (input.saleType === 'OWN_FARM') {
        await tx.$queryRaw`SELECT id FROM "Batch" WHERE id = ${input.batchId} FOR UPDATE`;
      }

      // Double-recording guard: same buyer, day and total entered recently.
      if (!input.confirmDuplicate) {
        const recent = await tx.sale.findMany({
          where: { buyerId: buyer.id, ...scopeFilter, status: { not: 'REJECTED' }, createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
          select: { invoiceNo: true, buyerId: true, date: true, totalAmount: true, createdAt: true },
        });
        const dup = recent.find(r => isLikelyDuplicateSale({ buyerId: buyer.id, date: new Date(input.date), totalAmount: total }, r));
        if (dup) {
          throw appError(409, 'DUPLICATE',
            `A sale to ${buyer.name} for ₦${Math.round(dup.totalAmount).toLocaleString('en-US')} on this date already exists (${dup.invoiceNo}). ` +
            'If this is a different sale, confirm below.');
        }
      }

      // Overselling guard (own-farm sales only): sold weight can never exceed what was harvested.
      if (input.saleType === 'OWN_FARM' && !ps) {
        const newKg = lines.reduce((a, l) => a + l.weightKg, 0);
        const live = { not: 'REJECTED' as const };
        const [harvested, sold] = await Promise.all([
          tx.harvestEvent.aggregate({ where: { batchId: input.batchId }, _sum: { liveWeightKg: true } }),
          tx.saleLine.aggregate({ where: { sale: { batchId: input.batchId, status: live } }, _sum: { weightKg: true } }),
        ]);
        let stock = checkSaleStock(harvested._sum.liveWeightKg ?? 0, sold._sum.weightKg ?? 0, newKg);
        if (stock.ok && input.harvestId) {
          const [h, hSold] = await Promise.all([
            tx.harvestEvent.findUnique({ where: { id: input.harvestId }, select: { liveWeightKg: true } }),
            tx.saleLine.aggregate({ where: { sale: { harvestId: input.harvestId, status: live } }, _sum: { weightKg: true } }),
          ]);
          stock = checkSaleStock(h?.liveWeightKg ?? 0, hSold._sum.weightKg ?? 0, newKg);
        }
        if (!stock.ok) {
          const reason = (input.oversellReason ?? '').trim();
          if (reason.length >= 5 && userRole !== 'FARM_HAND') {
            await audit('Sale', 'oversell-override', 'oversell_override', userId, null,
              { batchId: input.batchId, requestedKg: newKg, availableKg: stock.availableKg, reason }, undefined, tx);
          } else {
            throw appError(409, 'OVERSELL', stock.message ?? 'Sale weight exceeds harvested weight');
          }
        }
      }

      // Pond-side sale: record the partial harvest in the same transaction, then link the sale to it.
      let linkedHarvestId = input.harvestId ?? null;
      if (ps && input.batchId) {
        const kg = lines.reduce((a, l) => a + l.weightKg, 0);
        const h = await tx.harvestEvent.create({
          data: {
            batchId: input.batchId, date: new Date(input.date), type: 'PARTIAL', method: 'pond-side',
            fishCount: pondFish!.count, liveWeightKg: kg,
            avgWeightG: (kg * 1000) / Math.max(pondFish!.count, 1),
            harvestMortalityCount: ps.harvestMortalityCount ?? 0,
            notes: input.juvenile ? 'Juveniles sold by count' : pondFish!.estimated ? `Recorded together with a pond-side sale. ${ESTIMATED_COUNT_NOTE}` : 'Recorded together with a pond-side sale', enteredById: userId,
            lines: { create: lines.map((l, i) => ({ gradeCode: l.gradeCode, count: i === 0 ? pondFish!.count : 0, weightKg: l.weightKg, unitPrice: l.priceBasis === 'FISH' ? juvenileKgPrice : l.unitPrice, lineTotal: lineOf(l) })) },
          },
        });
        await tx.batch.updateMany({ where: { id: input.batchId, status: 'ACTIVE' }, data: { status: 'HARVESTING' } });
        await audit('HarvestEvent', h.id, 'create_pond_side', userId, null, h, undefined, tx);
        linkedHarvestId = h.id;
      }

      // Credit check (credit sales only: a cash sale adds no debt). Invoices still waiting for approval count as debt,
      // and the buyer row is locked so two simultaneous sales cannot both slip under the limit.
      if (input.paymentTermsDays > 0) {
        await tx.$queryRaw`SELECT id FROM "Buyer" WHERE id = ${buyer.id} FOR UPDATE`;
        const [outstanding, waiting] = await Promise.all([
          tx.sale.aggregate({ where: { buyerId: buyer.id, status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] } }, _sum: { totalAmount: true, paidAmount: true } }),
          tx.sale.aggregate({ where: { buyerId: buyer.id, status: 'PENDING_APPROVAL' }, _sum: { totalAmount: true } }),
        ]);
        const currentDebt = (outstanding._sum.totalAmount ?? 0) - (outstanding._sum.paidAmount ?? 0);
        const cc = creditCheck(buyer.creditLimit, currentDebt, waiting._sum.totalAmount ?? 0, total);
        if (!cc.ok) {
          throw Object.assign(new Error(`Credit limit exceeded. Limit: ₦${Math.round(buyer.creditLimit).toLocaleString('en-US')}; this sale would bring what ${buyer.name} owes (including invoices awaiting approval) to ₦${Math.round(cc.exposure).toLocaleString('en-US')}.`), { status: 400 });
        }
      }

      // Sequential invoice number for this farm and year, allocated in the same transaction as the sale: no gaps, no repeats.
      const year = Number(watDateKey().slice(0, 4));
      const [{ lastNo }] = await tx.$queryRaw<{ lastNo: number }[]>`
        INSERT INTO "InvoiceCounter" ("farmId", "year", "lastNo") VALUES (${buyer.farmId}, ${year}, 1)
        ON CONFLICT ("farmId", "year") DO UPDATE SET "lastNo" = "InvoiceCounter"."lastNo" + 1
        RETURNING "lastNo"`;
      const invoiceNo = formatInvoiceNo(year, Number(lastNo));

      // Create Sale
      const sale = await tx.sale.create({
        data: {
          clientId: input.clientId ?? null, 
          saleType: input.saleType,
          batchId: input.batchId ?? null, 
          referralSiteId: input.referralSiteId ?? null,
          brokerageFee: input.brokerageFee ?? 0,
          harvestId: linkedHarvestId,
          buyerId: input.buyerId, invoiceNo, date: new Date(input.date), dueDate, totalAmount: total,
          paidAmount: initialPaid, paymentTermsDays: input.paymentTermsDays, status: initialStatus,
          lines: { create: lines.map(l => ({ ...l, lineTotal: lineOf(l) })) },
        },
      });
      
      // Cash payment if Terms = 0
      if (!needsApproval && input.paymentTermsDays === 0) {
        await tx.payment.create({
          data: { clientId: input.clientId ? `${input.clientId}-cash` : null, saleId: sale.id, date: new Date(input.date), amount: total, method: 'cash', recordedById: userId },
        });
      }
      
      await audit('Sale', sale.id, 'create', userId, null, sale, undefined, tx);
      return sale;
    });
  } catch (e: any) {
    if (e.code === 'P2002' && input.clientId) {
      const existing = await prisma.sale.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }
    throw e;
  }
}

// ============================================================
// RESTORED RECORD PAYMENT FUNCTION (Fixes the unclosed bracket)
// ============================================================
export async function recordPayment(
  input: { clientId?: string; saleId: string; date: string; amount: number; method: string; reference?: string; confirmDuplicate?: boolean },
  userId: string,
  siteIds: string[],
) {
  const dateIssue = paymentDateProblem(input.date, watDateKey());
  if (dateIssue) throw appError(400, 'BAD_DATE', dateIssue);
  return await prisma.$transaction(async (tx) => {
    // A retried (offline-queued) payment must return the original, not fail the balance check below.
    if (input.clientId) {
      const existing = await tx.payment.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }

    const rows = await tx.$queryRaw<Array<{ paidAmount: number; totalAmount: number; siteId: string | null; referralSiteId: string | null; status: string }>>`
      SELECT s."paidAmount", s."totalAmount", p."siteId", s."referralSiteId", s.status::text
      FROM "Sale" s 
      LEFT JOIN "Batch" b ON b.id = s."batchId" 
      LEFT JOIN "Pond" p ON p.id = b."pondId"
      WHERE s.id = ${input.saleId} FOR UPDATE OF s
    `;
    const sale = rows[0];
    if (!sale) throw Object.assign(new Error('Sale not found'), { status: 404 });
    
    // Own-farm sales are scoped by the batch's site; aggregated/brokered sales by their referral site.
    const scopeSite = sale.siteId ?? sale.referralSiteId;
    if (!scopeSite || !siteIds.includes(scopeSite)) throw Object.assign(new Error('Forbidden'), { status: 403 });
    
    if (sale.status === 'PENDING_APPROVAL' || sale.status === 'REJECTED') {
      throw Object.assign(new Error('Cannot pay an unapproved or rejected sale'), { status: 400 });
    }
    const payAmount = round2(input.amount);
    if (sale.paidAmount + payAmount > sale.totalAmount + 0.01) {
      throw Object.assign(new Error('Payment exceeds invoice balance'), { status: 400 });
    }

    if (!input.confirmDuplicate) {
      const earlier = await tx.payment.findMany({
        where: { saleId: input.saleId, reversedAt: null },
        select: { amount: true, method: true, date: true, reference: true, createdAt: true },
      });
      const incoming = { amount: input.amount, method: input.method, date: new Date(input.date), reference: input.reference };
      if (earlier.some(e => isLikelyDuplicatePayment(incoming, e))) {
        throw appError(409, 'DUPLICATE',
          'This looks like a payment that was already recorded (same reference, or the same amount just now). If it is a different payment, confirm below.');
      }
    }

    const p = await tx.payment.create({
      data: {
        clientId: input.clientId ?? null, saleId: input.saleId,
        date: new Date(input.date), amount: payAmount,
        method: input.method, reference: input.reference, recordedById: userId,
      },
    });
    const newPaid = round2(sale.paidAmount + payAmount);
    const status = newPaid >= sale.totalAmount - 0.01 ? 'PAID' : 'PARTIAL';
    await tx.sale.update({ where: { id: input.saleId }, data: { paidAmount: newPaid, status } });
    await audit('Payment', p.id, 'create', userId, null, p, undefined, tx);
    return p;
  });
}

/**
 * Reverse a recorded payment (entered wrongly, duplicated, bounced). The payment is kept, marked reversed with who/when/why,
 * and the sale's paid amount and status are recomputed from the payments that still count.
 */
export async function reverseSalePayment(
  paymentId: string, reason: string, userId: string, role: string, siteIds: string[],
) {
  const why = reasonOk(reason);
  if (!why.ok) throw Object.assign(new Error(why.message), { status: 400 });
  return prisma.$transaction(async (tx) => {
    const pay = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!pay) throw Object.assign(new Error('Payment not found'), { status: 404 });
    // Lock the sale first so a simultaneous payment or reversal cannot read a stale paid amount.
    const rows = await tx.$queryRaw<Array<{ totalAmount: number; siteId: string | null; referralSiteId: string | null; status: SaleStatus }>>`
      SELECT s."totalAmount", p."siteId", s."referralSiteId", s.status::text AS status
      FROM "Sale" s
      LEFT JOIN "Batch" b ON b.id = s."batchId"
      LEFT JOIN "Pond" p ON p.id = b."pondId"
      WHERE s.id = ${pay.saleId} FOR UPDATE OF s
    `;
    const sale = rows[0];
    if (!sale) throw Object.assign(new Error('Sale not found'), { status: 404 });
    const scopeSite = sale.siteId ?? sale.referralSiteId;
    if (!scopeSite || !siteIds.includes(scopeSite)) throw Object.assign(new Error('Forbidden'), { status: 403 });

    // Re-read after the lock: another request may have reversed it already.
    const fresh = await tx.payment.findUnique({ where: { id: paymentId } });
    const can = canReversePayment({ reversedAt: fresh?.reversedAt ?? null }, role);
    if (!can.ok) throw Object.assign(new Error(can.message), { status: can.message.startsWith('Manager') ? 403 : 409 });

    const all = await tx.payment.findMany({ where: { saleId: pay.saleId }, select: { id: true, amount: true, reversedAt: true } });
    const plan = saleAfterReversal(sale.totalAmount, remainingPaid(all, paymentId), sale.status);
    if (!plan.ok) throw Object.assign(new Error(plan.message), { status: 400 });

    const updated = await tx.payment.update({
      where: { id: paymentId },
      data: { reversedAt: new Date(), reversedById: userId, reverseReason: reason.trim() },
    });
    await tx.sale.update({ where: { id: pay.saleId }, data: { paidAmount: plan.paidAmount, status: plan.status } });
    await audit('Payment', paymentId, 'reverse', userId,
      { amount: pay.amount, saleStatus: sale.status }, { reason: reason.trim(), paidAmount: plan.paidAmount, status: plan.status }, undefined, tx);
    return { payment: updated, saleId: pay.saleId, paidAmount: plan.paidAmount, status: plan.status };
  });
}

/**
 * One payment from a buyer covering several invoices (oldest due first). Each invoice gets its own payment row and receipt.
 * The buyer and every open invoice are locked, so a payment recorded at the same moment cannot be allocated twice.
 * Resending the same clientId returns what was saved the first time.
 */
export async function recordBuyerPayment(
  input: { clientId?: string; buyerId: string; date: string; amount: number; method: string; reference?: string; confirmDuplicate?: boolean },
  userId: string, farmId: string, siteIds: string[],
) {
  const dateIssue = paymentDateProblem(input.date, watDateKey());
  if (dateIssue) throw appError(400, 'BAD_DATE', dateIssue);
  return prisma.$transaction(async (tx) => {
    if (input.clientId) {
      const prior = await tx.payment.findMany({ where: { clientId: { startsWith: `${input.clientId}:` } }, orderBy: { createdAt: 'asc' } });
      if (prior.length > 0) return { payments: prior, allocations: prior.map(p => ({ saleId: p.saleId, amount: p.amount })) };
    }
    const buyer = await tx.buyer.findUnique({ where: { id: input.buyerId }, select: { id: true, farmId: true } });
    if (!buyer || buyer.farmId !== farmId) throw Object.assign(new Error('Buyer not found'), { status: 404 });
    await tx.$queryRaw`SELECT id FROM "Buyer" WHERE id = ${buyer.id} FOR UPDATE`;

    const rows = await tx.$queryRaw<Array<{ id: string; invoiceNo: string; totalAmount: number; paidAmount: number; dueDate: Date; date: Date; siteId: string | null; referralSiteId: string | null }>>`
      SELECT s.id, s."invoiceNo", s."totalAmount", s."paidAmount", s."dueDate", s.date, p."siteId", s."referralSiteId"
      FROM "Sale" s
      LEFT JOIN "Batch" b ON b.id = s."batchId"
      LEFT JOIN "Pond" p ON p.id = b."pondId"
      WHERE s."buyerId" = ${buyer.id} AND s.status::text IN ('UNPAID','PARTIAL','OVERDUE')
      FOR UPDATE OF s
    `;
    const open = rows.filter(r => { const site = r.siteId ?? r.referralSiteId; return !!site && siteIds.includes(site); });
    const plan = allocatePayment(input.amount, open.map(r => ({
      id: r.id, invoiceNo: r.invoiceNo, balance: round2(r.totalAmount - r.paidAmount),
      dueDate: new Date(r.dueDate).toISOString().slice(0, 10), date: new Date(r.date).toISOString().slice(0, 10),
    })));
    if (!plan.ok) throw Object.assign(new Error(plan.message), { status: 400 });

    const ref = (input.reference ?? '').trim();
    if (!input.confirmDuplicate && ref) {
      const same = await tx.payment.findFirst({ where: { reversedAt: null, reference: { equals: ref, mode: 'insensitive' }, sale: { buyerId: buyer.id } }, select: { id: true } });
      if (same) throw appError(409, 'DUPLICATE', 'A payment with this reference was already recorded for this buyer. If it is a different payment, confirm below.');
    }

    const byId = new Map(open.map(r => [r.id, r]));
    const created = [];
    for (const a of plan.allocations) {
      const sale = byId.get(a.saleId)!;
      const p = await tx.payment.create({
        data: {
          clientId: input.clientId ? `${input.clientId}:${a.saleId}` : null, saleId: a.saleId,
          date: new Date(input.date), amount: a.amount, method: input.method, reference: input.reference, recordedById: userId,
        },
      });
      const newPaid = round2(sale.paidAmount + a.amount);
      await tx.sale.update({ where: { id: a.saleId }, data: { paidAmount: newPaid, status: newPaid >= sale.totalAmount - 0.01 ? 'PAID' : 'PARTIAL' } });
      await audit('Payment', p.id, 'create', userId, null, { ...p, note: 'part of a lump-sum buyer payment' }, undefined, tx);
      created.push(p);
    }
    return { payments: created, allocations: plan.allocations };
  }, { timeout: 20_000, maxWait: 10_000 });
}
