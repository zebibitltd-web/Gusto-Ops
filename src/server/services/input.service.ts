import { lineAmount } from '@/lib/finance/money';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { appError } from '@/lib/api-error';
import { isLikelyDuplicateInput } from '@/lib/finance/sale-guards';

export interface InputInput {
  siteId: string;
  vendorId: string;
  batchId?: string;
  itemType: 'FINGERLINGS' | 'FEED' | 'MEDICATION' | 'CHEMICALS' | 'EQUIPMENT' | 'PACKAGING' | 'ICE' | 'TRANSPORT' | 'OTHER';
  itemName: string;
  feedProductId?: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  deliveryDate: string;
  receiptNo?: string;
  notes?: string;
  photoUrl?: string;
  isBackfill?: boolean;
  source?: 'receipt' | 'estimate';
  dueDate?: string;
  clientId?: string;
  /** The person confirmed this is a different receipt from a similar one just recorded. */
  confirmDuplicate?: boolean;
}

export async function recordInput(input: InputInput, userId: string, allowedSiteIds: string[]) {
  if (!allowedSiteIds.includes(input.siteId)) {
    throw Object.assign(new Error('Forbidden'), { status: 403 });
  }

  const [site, vendor, batchForInput] = await Promise.all([
    prisma.site.findUnique({ where: { id: input.siteId }, select: { farmId: true } }),
    prisma.vendor.findUnique({ where: { id: input.vendorId }, select: { farmId: true } }),
    input.batchId ? prisma.batch.findUnique({ where: { id: input.batchId }, select: { pond: { select: { siteId: true } } } }) : Promise.resolve(null),
  ]);
  if (!site) throw Object.assign(new Error('Site not found'), { status: 404 });
  if (!vendor || vendor.farmId !== site.farmId) throw Object.assign(new Error('Vendor does not belong to this farm'), { status: 400 });
  if (input.batchId && (!batchForInput || batchForInput.pond.siteId !== input.siteId)) {
    throw Object.assign(new Error('Batch does not belong to this site'), { status: 400 });
  }
  if (input.itemType === 'FEED' && input.unit !== 'kg' && input.unit !== 'bag') {
    throw Object.assign(new Error('Feed must be recorded in kg or bags so stock stays correct.'), { status: 400 });
  }

  if (input.isBackfill && input.itemType === 'FEED' && input.unit !== 'kg') {
    throw Object.assign(new Error('Backfilled feed must be in kg.'), { status: 400 });
  }

  // H1 Fix: Require feedProductId for live FEED receipts
  if (input.itemType === 'FEED' && !input.isBackfill && !input.feedProductId) {
    throw Object.assign(new Error('feedProductId is required for FEED receipts'), { status: 400 });
  }

  if (input.isBackfill && input.itemType === 'FEED' && input.batchId) {
    const onboarding = await prisma.batchOnboarding.findUnique({ where: { batchId: input.batchId } });
    if (onboarding && onboarding.priorFeedKg > 0) {
      throw Object.assign(
        new Error(`This batch already has ${onboarding.priorFeedKg} kg of prior feed as an estimate. Reset it first.`),
        { status: 409 },
      );
    }
  }

  if (input.clientId) {
    const existing = await prisma.inputReceipt.findUnique({ where: { clientId: input.clientId } });
    if (existing) return existing;
  }

  // Double-recording guard: same vendor, item, quantity and price entered moments ago (double tap), or a reused receipt number.
  if (!input.confirmDuplicate && !input.isBackfill) {
    const recent = await prisma.inputReceipt.findMany({
      where: {
        siteId: input.siteId, vendorId: input.vendorId, voidedAt: null,
        OR: [
          { recordedAt: { gte: new Date(Date.now() - 15 * 60_000) } },
          ...(input.receiptNo?.trim() ? [{ receiptNo: input.receiptNo.trim() }] : []),
        ],
      },
      select: { vendorId: true, itemName: true, quantity: true, unitPrice: true, deliveryDate: true, receiptNo: true, recordedAt: true },
    });
    const incoming = { vendorId: input.vendorId, itemName: input.itemName, quantity: input.quantity, unitPrice: input.unitPrice, deliveryDate: new Date(input.deliveryDate), receiptNo: input.receiptNo };
    if (recent.some(r => isLikelyDuplicateInput(incoming, r))) {
      throw appError(409, 'DUPLICATE',
        'This looks like a receipt that was already recorded (same vendor and item just now, or the same receipt number). If it is a different delivery, confirm below.');
    }
  }

  const totalAmount = lineAmount(input.quantity, input.unitPrice);

  try {
    return await prisma.$transaction(async (tx) => {
      const receipt = await tx.inputReceipt.create({
        data: {
          clientId: input.clientId ?? null,
          siteId: input.siteId,
          vendorId: input.vendorId,
          batchId: input.batchId ?? null,
          feedProductId: input.feedProductId ?? null,
          itemType: input.itemType,
          itemName: input.itemName,
          quantity: input.quantity,
          remainingQty: input.quantity, // <--- FIXED: Tracks the remaining quantity in original units
          unit: input.unit,
          unitPrice: input.unitPrice,
          totalAmount,
          deliveryDate: new Date(input.deliveryDate),
          receiptNo: input.receiptNo ?? null,
          notes: input.notes ?? null,
          photoUrl: input.photoUrl ?? null,
          recordedById: userId,
          isBackfill: input.isBackfill ?? false,
          backfilledAt: input.isBackfill ? new Date() : null,
          source: input.source ?? 'receipt',
          dueDate: input.dueDate ? new Date(input.dueDate) : null,
        },
      });

      // H1 Fix: Validate farm ownership before incrementing stock
      if (input.itemType === 'FEED' && input.feedProductId) {
        const feed = await tx.feedProduct.findUnique({ where: { id: input.feedProductId } });
        const site = await tx.site.findUnique({ where: { id: input.siteId }, select: { farmId: true } });
        if (!feed || !site || feed.farmId !== site.farmId) {
          throw Object.assign(new Error('Feed product does not belong to this farm'), { status: 400 });
        }
        
        const kgAdded = input.unit === 'bag'
          ? input.quantity * feed.kgPerBag
          : input.unit === 'kg'
          ? input.quantity
          : 0;
          
        if (kgAdded > 0) {
          await tx.feedProduct.update({
            where: { id: feed.id },
            data: { stockKg: { increment: kgAdded } },
          });
        }
      }

      await audit('InputReceipt', receipt.id, input.isBackfill ? 'backfill' : 'create', userId, null, receipt, undefined, tx);
      return receipt;
    });
  } catch (e: any) {
    if (e.code === 'P2002' && input.clientId) {
      const existing = await prisma.inputReceipt.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }
    throw e;
  }
}