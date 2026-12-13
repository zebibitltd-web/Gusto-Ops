# Gusto Ops: Engineering Handoff

Next.js 16 / Prisma 6 / Neon Postgres. Read this first in any new session, then run `git log --oneline | head`.

## Working rules
- Provide complete file replacements. Verify with `npx tsc --noEmit` and `npx vitest run` before shipping.
- No `prisma db push`. Migrations are additive SQL under `prisma/migrations/`; test on a Neon branch first, never production.
- Money logic lives in pure, unit-tested functions (see `src/lib/automation/`).

## Neon
- Project `GustoOps` (`morning-band-82019361`), production branch `br-winter-cherry-bd9wubsm`.
- Audit sandbox copy: `audit-sandbox-20261211` (`br-fancy-credit-bd47blma`). Production is read-only for audits.

## Done
- Phase 1 (utilities in P&L/analytics) and Phase 2 (task approval workflow) shipped earlier.
- **Stage A (branch `stage-a-correctness`)**: shared survivor count (`survivors.ts`) used by baseline/projection/transfer; closed-batch guards on logs/harvests/growth checks; rejected sales excluded from revenue; scope checks on rejectSale/deleteSale/setPondRate/expenses; overdue-invoice alert fires once and carries farm/batch; HARVESTING batches included in missed-log checks; projection uses the batch's own feed product; offline queue keeps rejected items (`dead` flag, Retry/Delete UI); task dependencies enforced; task approve/complete state guards + audit; farm hands no longer see Pending Approval tab; transfers carry feed link and activate destination pond.

- **Stage B (branch `stage-b-cost-engine`)**: `FeedConsumption` FIFO layers (reverse-then-apply on every log edit; per-product row lock); shared cost engine (`src/lib/finance/cost-breakdown.ts` pure + `src/server/services/cost.service.ts` loader) used by closeout, projection, batch page ("Cost to date" card) and Analytics (accrual basis; unconsumed feed shown as inventory); opening costs per batch (`setOpeningCosts`, stored as CostRecord categories OPENING_FEED/OPENING_FINGERLINGS/OPENING_OTHER, audited); list-price ESTIMATES (flagged) for prior feed, pre-FIFO logs and FIFO shortfalls; reversible `Batch.isTest` / `PondRate.isTest` (two pond-001 batches flagged; hidden from lists/analytics; test rates ignored by bill generation). Migration `20261212040000_fifo_layers_and_test_flag` (additive; tested on Neon sandbox branch).

- **Stage C1 (branch `stage-c-utilities`)**: rent + flat power billed per pond for ACTIVE days only (stocking day..closing day inclusive; current month accrues to today; rate in force per day, same-day ties -> newest; pure logic in `src/lib/finance/utilities.ts`, 14 tests). Bills unique per pond+batch+month+type. `SharedExpense` events (diesel = equal split across ponds with an active batch at the site that day; water/labor/depreciation by biomass; unallocated amount kept as overhead; void-with-reason, never delete; PAID bills never altered). Missing-rate banner, bulk rate setter, audited actions (`src/app/actions/utilities.ts`, `src/server/services/utilities.service.ts`). Migration `20261212050000_shared_expenses_and_bill_key`. Pond 003 uses a 45% CP feed at 7,700/kg: that price is CORRECT.

## Decisions (owner-approved)
- Rent only for pond-days with an active batch; empty ponds show "Empty" (derive from batches).
- Power: per-site kWh meter readings (Manager/Owner only, audited, corrections void+re-enter) x dated tariff, OR flat monthly charge. Split equally per active pond-day at the site.
- Diesel: emergency site-level expense, split equally across ponds with an active batch at that site on that date; unallocated if none.
- Feed cost follows FIFO consumption layers; one shared `getBatchCostBreakdown()` feeds closeout, projection, batch page, analytics (accrual basis).

## Live-data findings (Dec 2026 snapshot)
- 15 ponds / 7 batches (5 active) / 6 daily logs / 0 PondBills ever generated / PondRates exist only on POND 001.
- Active legacy batches (PONDs 003, 004, 005, 008, 009) were onboarded mid-cycle: prior feed (e.g. 185 kg) and fingerling cost have NO cost recorded, so batch cost is understated. Needs an opening-cost mechanism (Stage B).
- Aqua G: FeedProduct.stockKg 49.9 vs sum of receipt remainingQty 63.9 (drift). `adjustStock` changes product stock without touching receipt layers.
- Aqua D/G/P etc. are DISTINCT feed products (different pellet size / crude protein): never merge. FIFO runs per product. POND 001 has two RENT rates with the same effectiveFrom (test data, flagged isTest).
- 9 ponds show status ACTIVE with no active batch.

## Remaining
- Stage B2 (optional): feed-stock reconciliation (`adjustStock` still edits product stock without touching receipt layers; Aqua G showed 14 kg drift). Stage C2: per-site kWh meter log (Manager/Owner only, audited, void+re-enter corrections, dated tariff, split per active pond-day) as an alternative to flat monthly power; needs owner input (frequency, tariff, which sites). Stage D: Empty-pond display. Stage E: more tests. Then Phases 3 to 5.
