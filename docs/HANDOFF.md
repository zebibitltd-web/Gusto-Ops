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

- **Stage F (branch `stage-f-feed-plan`)**: feeding schedule (BOTH / AM_ONLY / PM_ONLY + ration %, effective-dated `FeedSchedule`) and open-ended `FeedHold` (withhold or reduce, reason, optional ramp 50%->75%). Single source of truth `src/lib/automation/feed-plan.ts` (pure, 18 tests): effective plan = base plan x schedule x hold/ramp. `DailyLog` gains `feedPlanKg`, `feedStatus` (NORMAL/REDUCED/WITHHELD vs PLAN, 90% tolerance) and `feedReason`; a reason is REQUIRED when a scheduled meal is short and no hold explains it. Reconciled: `submitLog` (effective target/status/reason, recommendation scaled), cron missed-log alerts only for scheduled meals (`missed-log.service.ts`) + FEED_HOLD_PROLONGED alert at 3+ days, dashboard plan line, log page/form, projection (confidence downgrade + warnings during/after holds; stock forecast uses NORMAL days), batch page `FeedPlanPanel` (Manager/Owner only). Migration `20261212060000_feed_schedule_and_holds`. Reasons: MEDICATION, WATER_STRESS, LOW_APPETITE, WEATHER, HANDLING, PRE_HARVEST, OTHER.
  - Known follow-ups: growth-check recommended feed does not yet apply hold/ration; pre-Stage-F logs are all marked NORMAL; the log-form plan hint is for today's date only (server enforces by log date).

- **Release 2+3 (branch `release-2-3`)**: 
  - *Phase 3 receipts*: Manager/Owner can correct quantity, unit price and delivery date (`planReceiptEdit` pure rules: quantity never below consumed; total never below paid; price change re-prices FIFO layers and affected log feed costs; stock follows quantity), record payments through the existing `InputPayment` ledger ("Mark paid in full"), and VOID untouched/unpaid receipts (kept for audit; excluded from stock, FIFO, costs via `voidedAt`). Code: `receipt-edit.ts`, `receipt.service.ts`, `actions/receipts.ts`, `inputs/ReceiptsTable.tsx`.
  - *Transfers carry cost*: fish-linked cost (fingerlings, feed, inputs, earlier transfers) moves proportionally to fish moved (`transfer-cost.ts`), as TRANSFER_IN/_OUT (+ `_EST` for the estimated part) cost records; pond utilities/pond expenses/harvest costs stay put; destination accrues its own rent/power from the transfer date. Source stays open; multiple transfers from one source supported; batch page warns when a batch has no fish left (stop pond billing by closing out).
  - *Stock reconcile (B2)*: `adjustStock` now needs a reason and writes the difference against receipt layers (WRITE_OFF layers, null log/batch); `reconcileStock` writes layer-vs-stock drift off oldest receipts; write-off cost shows in Analytics overhead. Fixed feed-products page not passing brand/pellet/threshold to the client.
  - *Other*: Empty/Resting/Occupied pond display derived from batches (`pond-status.ts`); dashboard and growth-check use the single survivor rule; growth-check recommended feed respects schedule/hold; log form has no silent default feed product; nightly bill refresh (PM cron, claim key `:BILLS`, unpaid bills only, previous month for first 5 days); permission fixes (batch delete site-scoped, last-owner guard, alert farm check); import counters; dead `getFarmAnalytics` removed; GitHub Actions CI (typecheck + vitest). Migration `20261213010000_receipt_void_and_stock_writeoffs`.
  - *Expense details* (`expenses/ExpensesClient.tsx`, `actions/expenses.ts`, pure rules `finance/expense-rules.ts`): tap a row for full details (note, site/pond, who logged, who decided and when, decision note, activity history from the audit log). Pending expenses can be edited (author or manager); managers approve or reject (reason required to reject) and can reverse an approved expense (reason required; it then stops counting). Approvals now record `approvedById/approvedAt` (manager-logged ones are auto-approved with the approver recorded); pond-tagged expenses take that pond's site; farm hands only see their own expenses, managers see their sites plus farm-wide. Migration `20261213020000_expense_decision_note`. Pre-existing approved expenses have no recorded approver (not back-filled). Receipt photo attachments on expenses are NOT built.
  - Open: FCR for batches that received/sent fish by transfer is approximate (feed history is not split); payments cannot be reversed (add if needed); phase 4/5 not started.

- **Phase 4a + quantity fix (branch `release-4a-qty-fix`)**:
  - *Calendar*: one `DatePicker` / `MonthPicker` / `DateTimePicker` (`src/app/components/ui/DatePicker.tsx`, react-day-picker v9 + date-fns) replaces ALL 24 native date/month/datetime inputs. Values keep the native string formats (`YYYY-MM-DD`, `YYYY-MM`, `YYYY-MM-DDTHH:mm`) so no server code changed; pure helpers in `src/lib/utils/date-input.ts` (local-calendar parsing, no UTC shifts). Popover is portaled at `z-[110]` above Dialog (`z-[100]`). Native `required` still works via an invisible input. Time-of-day stays a native `<input type="time">`.
  - *Lagos "today"*: every "today" default and server not-in-future check now uses `todayLagos()` (was the UTC date, wrong for the first hour of each Lagos day and could reject a date the calendar allowed).
  - *Float residue fix*: Postgres trigger `normalize_feed_qty()` (migration `20261215010000_normalize_feed_quantities`) rounds `InputReceipt.remainingQty` and `FeedProduct.stockKg` to 6 dp and snaps |x|<1e-6 to 0 on every insert/update; existing residue cleaned. UI uses `fmtQty/cleanQty` (`src/lib/qty.ts`). Triggers are not in `schema.prisma` (by design).
  - `vitest.config.ts` added (`@` alias + JSX). A production `next build` was verified in a scratch copy (Google Fonts stubbed because the sandbox is offline).
  - Next: 4b analytics redesign (period-aware cost engine, pie + bar + date-range filter), then Phase 5 (needs species data from the owner).

## Decisions (owner-approved)
- Rent only for pond-days with an active batch; empty ponds show "Empty" (derive from batches).
- Power: per-site kWh meter readings (Manager/Owner only, audited, corrections void+re-enter) x dated tariff, OR flat monthly charge. Split equally per active pond-day at the site.
- Diesel: emergency site-level expense, split equally across ponds with an active batch at that site on that date; unallocated if none.
- Feed cost follows FIFO consumption layers; one shared cost engine (`getBatchCost` / `getBatchCosts` in `src/server/services/cost.service.ts`, pure builder `buildCostBreakdown`) feeds closeout, projection, batch page, analytics (accrual basis).

## Live-data findings (Dec 2026 snapshot)
- 15 ponds / 7 batches (5 active) / 6 daily logs / 0 PondBills ever generated / PondRates exist only on POND 001.
- Active legacy batches (PONDs 003, 004, 005, 008, 009) were onboarded mid-cycle: prior feed (e.g. 185 kg) and fingerling cost have NO cost recorded, so batch cost is understated. Needs an opening-cost mechanism (Stage B).
- Aqua G: FeedProduct.stockKg 49.9 vs sum of receipt remainingQty 63.9 (drift). `adjustStock` changes product stock without touching receipt layers.
- Aqua D/G/P etc. are DISTINCT feed products (different pellet size / crude protein): never merge. FIFO runs per product. POND 001 has two RENT rates with the same effectiveFrom (test data, flagged isTest).
- 9 ponds show status ACTIVE with no active batch.

## Remaining
Stage C2: per-site kWh meter log (Manager/Owner only, audited, void+re-enter corrections, dated tariff, split per active pond-day) as an alternative to flat monthly power; needs owner input (frequency, tariff, which sites). Stage D: Empty-pond display. Stage E: more tests. Then Phases 3 to 5.
