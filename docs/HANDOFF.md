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

## Decisions (owner-approved)
- Rent only for pond-days with an active batch; empty ponds show "Empty" (derive from batches).
- Power: per-site kWh meter readings (Manager/Owner only, audited, corrections void+re-enter) x dated tariff, OR flat monthly charge. Split equally per active pond-day at the site.
- Diesel: emergency site-level expense, split equally across ponds with an active batch at that site on that date; unallocated if none.
- Feed cost follows FIFO consumption layers; one shared `getBatchCostBreakdown()` feeds closeout, projection, batch page, analytics (accrual basis).

## Live-data findings (Dec 2026 snapshot)
- 15 ponds / 7 batches (5 active) / 6 daily logs / 0 PondBills ever generated / PondRates exist only on POND 001.
- Active legacy batches (PONDs 003, 004, 005, 008, 009) were onboarded mid-cycle: prior feed (e.g. 185 kg) and fingerling cost have NO cost recorded, so batch cost is understated. Needs an opening-cost mechanism (Stage B).
- Aqua G: FeedProduct.stockKg 49.9 vs sum of receipt remainingQty 63.9 (drift). `adjustStock` changes product stock without touching receipt layers.
- Duplicate FeedProduct rows ("Aqua D" x3 at different prices). POND 001 has two RENT rates with the same effectiveFrom.
- 9 ponds show status ACTIVE with no active batch.

## Remaining
- Stage B: consumption layers + opening costs + shared cost engine. Stage C: utilities (rent/kWh/flat/diesel, meter log). Stage D: Empty-pond display. Stage E: more tests. Then Phases 3 to 5.
