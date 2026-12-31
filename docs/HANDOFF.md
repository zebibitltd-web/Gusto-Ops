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

- **Release 6: feed model v2 (branch `release-6-feed-model`)** — replaces the day-number/per-1,000-fish catfish feed plan with an FAO-referenced, biomass-based model:
  - *Ration* (`src/lib/automation/ration.ts`): FAO AFFRIS Table 9 (% body weight/day by weight band 1-10/10-25/25-50/50-100/100-300/300+ g and temperature 16-32 C, interpolated). Daily target = biomass x FAO % x farm "ration factor" (default 75%, per-batch override). Stage is chosen by the batch's own mean weight, never by day number.
  - *Progressive weight* (`growth-estimate.ts`, `batch-state.service.ts`): between weigh-ins the weight is estimated forward (conservative, capped at 14 days, flagged as estimated); the next weigh-in replaces it. Works for new stockings, onboarded legacy batches and branched (transferred) batches (child baseline = weight entered at transfer).
  - *Shifts* (`feed-plan.ts`): AM = day shift, PM = evening shift; schedule chooses which shifts feed, ration %, and a configurable day/evening split (`FeedSchedule.amSharePct`, default 40/60). `mealPlan` now takes the ration (kg) instead of a day-table lookup.
  - *SGR/FCR* (`performance.ts`, `performance.service.ts`): one definition from MEASURED weigh-ins only; baseline = stocking (or transfer) or, for onboarded batches, the onboarding weigh-in; windows since-baseline and last-interval; economic and biological FCR; FAO benchmarks (<1 for 1-24 g, ~1.2 for 25-800 g, typical 1.0-1.6); farm targets are settings. Closeout (`closeoutFcr`, transferred-out biomass counted as output), projection (scenario table from the farm FCR scenarios; plan line = straight line to the batch target weight over its cycle), growth check, FCR chart and dashboard all use it.
  - *Settings* (`feed-settings.ts`, Config key `feed.settings`, page `/admin/feeding`): ration factor, reduced-feed tolerance (default 75%), assumed temperature (28 C), FCR targets (grow-out 1.3, nursery 1.1), FCR scenarios (default 1.2/1.4/1.6, used by projections), target weights, stale-weight days. Also: apply a shift schedule to many batches; "Re-evaluate recent logs" (clears reasons that only existed because of the old plan).
  - *Nursery*: `Batch.stage` (NURSERY/GROW_OUT; auto-inferred under 25 g), `targetWeightG`, `rationFactor`; bulk weighing (count + total weight, >=20 fish); weekly bulk-weigh tasks; nursery FCR benchmark/target; manager action `updateBatchSettings`.
  - *Water*: water temperature now captured on the log form (column already existed); un-ionised ammonia (Emerson) alerts vs FAO ~0.1 mg/L NH3-N, temperature alert outside 22-32 C, pH below 6 critical. The legacy pH "flow plan" rules (7.2/7.5/8.0) are kept but are NOT FAO limits: confirm their origin.
  - *Tasks*: weigh tasks complete automatically when a growth check is saved and cannot be completed without weights; migration reclassified 16 historical weigh tasks that were completed without weights as SKIPPED.
  - *Utilities*: backfill preview + one-click backfill of missing months; rate saves skip identical rates; labels show site + pond (pond codes REPEAT across sites, e.g. POND 003 exists at two sites); stale missed-log alerts auto-close after 3 days.
  - Migration `20261217010000_feed_model_v2` (adds columns + `TEMP_OUT_OF_RANGE` alert type; infers nursery batches; reclassifies hollow weigh tasks). Dry-run against production: nursery = GUSTO-002 POND 003 and POND 004; 16 tasks.
  - Correction to an earlier audit note: there were NO duplicate pond rates; identical-looking rows were different ponds at two sites.
  - Phase 5 (multi-species) remains PENDING until the owner's expert review of the species playbook.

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

## Release 7: audit fixes (logo upload + security/integrity)
- Logo upload: image is validated (JPG/PNG/WebP), shrunk to 512 px PNG before upload (phone photos exceeded Cloudinary's 5 MB limit), and the real error is shown; sign route reports missing CLOUDINARY_* variables.
- Login: DB-backed lockout (10 wrong PINs / 15 min per account) because the Redis limiter fails open when Upstash is not configured; weak PINs (repeated/sequential) rejected on PIN change.
- Payments: retried offline payments return the original instead of failing the balance check; aggregated/brokered sales are now site-scoped (were open to any signed-in manager).
- Sales: buyer must belong to the sale's farm; errors no longer leak raw messages.
- Receipts: vendor and batch must belong to the site's farm/site; feed receipts only in kg or bags.
- Low-stock alert: one open alert per product (was a new one every night). "Acknowledge all" now also clears farm-level alerts the bell counts.
- /api/health no longer exposes user count or raw database errors.
- Batch CSV export: farm hands do not get sales amounts; spreadsheet formula injection guarded.
- Imports: row cap (500), type validation, skipped count returned.
- Daily log: date must be YYYY-MM-DD, not in the future, not before stocking.

## Release 9: double-recording and overselling guards
- Sales (own farm): sold kg across the batch (pending and approved, not rejected) can never exceed harvested kg (plus a 1%/0.5 kg tolerance); if a harvest is linked, that harvest's own kg is also enforced. Checked inside a transaction with the batch row locked, so simultaneous saves cannot both pass. Managers/owners can override with a written reason (audited as `oversell_override`); farm hands cannot.
- Duplicate sales: same buyer + day + invoice total entered in the last 7 days asks for confirmation. Duplicate payments: same reference on the same sale, or same amount/method/day within 15 minutes, asks for confirmation. Duplicate harvests: same batch/day/fish count/weight asks for confirmation; a harvest of more fish than the records show remaining asks for confirmation.
- Rules are pure functions in `src/lib/finance/sale-guards.ts` (tested). Server returns HTTP 409 with `code` (DUPLICATE / OVERSELL / OVERCOUNT); the forms show the message and a confirm button. Forms now show the server's real message instead of "HTTP 400".
- Offline-queued records that hit a guard on sync are rejected (409) and must be re-entered online and confirmed.
- Task approval logic is unchanged (managers/owners auto-complete their own tasks).

## Release 10: partial-harvest (pond-side) sales + Phase 4b analytics
- Pond-side sales: when fish are sold straight from the pond (e.g. POND 003) the manager ticks "Sold straight from the pond (partial harvest)" on the sale form and enters the fish count. The sale creates a PARTIAL HarvestEvent (method `pond-side`, kg from the sale lines), the batch moves ACTIVE -> HARVESTING, and the oversell check is skipped because the sale itself is the harvest. Farm hands cannot use it; own-farm sales only; not combinable with a chosen harvest. Fish count goes through the same over-count guard.
- Fix path for old sales: the sale detail page shows "No harvest linked to this sale" with a fish-count form (`src/app/actions/sale-harvest.ts`, `createHarvestFromSale`) that creates the harvest from the sale lines on the sale date and links it.
- Analytics (`/analytics`): period picker (This Month / Last Month / Year to date / All time / Custom), default Year to date from 1 January. Revenue is by sale date; cash collected is by payment date and shown separately; "Owed by Buyers" is today's balance, not period-bound. Cost pie + revenue-vs-costs bars (weekly buckets when the span is <= 62 days, otherwise calendar months).
- Cost engine is period-aware (`costsInWindow` in `cost.service.ts`): receipts by delivery date, logs by log date, FIFO layers by consumption date, bills spread by day within the month (`billShare`), pond expenses by date, harvest costs by harvest date. Without a window it behaves exactly as before (lifetime). Tests prove buckets add up to the whole window.
- Non-batch costs in the period: approved farm expenses not attributed to a pond, unallocated shared expenses, feed write-offs, and non-feed supplies with no batch.
- Cost per kg = lifetime cost of batches harvested in the period / their lifetime kg. FCR and survival average the batches closed in the period.
- Site filter now keeps the other query parameters.

## Release 11: concise UI hints
- Helper text is now short, plain and consistent (no "Please", "Note:", "Tip:", no multi-sentence explanations). Convention: one fragment per hint, sentence case, detail lives in HANDOFF/docs, not the UI.
- Daily log feed plan is a compact grid (avg weight, water, daily target with FAO reference, pellet) plus one line per shift, e.g. "Day shift 1.8 kg · FAO 2.4 kg".

## Release 12: weighing precision
- `src/lib/automation/weigh-stats.ts` (tested): sample SD (n-1, was population), 95% Student-t confidence margin, CV, rating (<=5% high, <=10% acceptable, else low), fish still needed for +-5%, outlier flags (median/MAD), plausibility checks, SGR uncertainty (delta method).
- Growth form: live precision panel, "Remove" for flagged weights, nursery bulk now takes several scoops (pooled mean; spread between scoops gives the precision), up to 300 individual weights (was 100), weights capped at 5000 g.
- Server: weigh day cannot be in the future; soft warnings (outlier weights, drop >10% since last weigh-in, growth above 6%/day grow-out or 12%/day nursery, deaths decreasing) return 409 `WEIGHT_CHECK` and need "Values are correct. Save" (audited as `upsert_confirmed_warnings`).
- Result shows mean +-%, interval SGR +-margin. Batch growth table has a Sample column (n and +-%). No migration; stored mean is unchanged, `sdG` is now the sample SD for new checks. Bulk `sdG` is implied from scoop spread.

## Release 13: in-app dialogs replace browser popups
- `src/lib/ui/dialogs.ts`: `confirmAction(message, {title, confirmLabel, danger})`, `promptText(message, {defaultValue, multiline, required})` (null on cancel, empty not accepted), `notify(message, 'error'|'success'|'info')` toasts. `DialogHost` is mounted once in `(app)/layout.tsx`; without a host they fall back to the native dialogs.
- All 40+ `confirm()`/`prompt()`/`alert()` calls across the app now use them (tasks, vendors, users, feeding, farms, notices, feed products, templates, utilities, ponds, buyers, sync, receipts, memos, batches). Delete actions are red and focus Cancel first; factory reset also needs the word RESET typed.
- New code must not call `window.confirm/alert/prompt`.

## Release 14: card notices capped
- `Notices` component (`src/app/components/Notices.tsx`): max 2 lines shown, rest behind "+N more" (native details, scrolls inside 10rem), duplicates removed, each line clamped to 2 lines. Used by ProjectionCard, BatchFeedingCard and the batch cost card. Use it for any new in-card warning list.
- `AlertsList` takes `limit` (dashboard batch cards use 1): "Show N more" expands inside a scrolling area; messages clamp to 2 lines.
- Source messages (projection warnings, performance notes) are now one short sentence each. Projection card no longer repeats the footer when there is no projection; feeding card does not repeat "needs a weigh-in" under the table.
- Small hint text moved from slate-400 to slate-500 for contrast.

## Release 15: dashboard batch cards
- Batch cards use the compact `Stat` tile (`src/app/components/Stat.tsx`) instead of nesting full `Card`s; tiles have a fixed label/value/sub structure so rows align. 2 columns on phones, 4 from `sm`.
- Header: pond, Day badge, cohort and alert count on one wrapping line with the three actions right-aligned. Feed strip is two lines (shift plan + badges; target/FAO/band/temp). The pulsing alert badge is gone; one alert shows, the rest expand.

## Release 16: back buttons
- `BackButton` (`src/app/components/ui/BackButton.tsx`) takes `href` + `label` and always links to the parent ("Back to Batch"), so it works on deep links, refreshes and new tabs. Without `href` it falls back to browser history. 44 px touch target.
- Added to every sub-page: admin tools and vendors (to Admin / Vendors), all batch actions (log, weigh, harvest, close-out, onboard, transfer, lineage to the batch), new batch / sale / task, buyer, vendor, task templates, utilities, sync, PIN. The three existing buttons (batch, sale, task detail) now point to their lists. Ad-hoc "←" links were replaced. New sub-pages must include one.

## Release 17: invoices and payment receipts with the farm logo
- `src/lib/documents/pdf.ts` builds a one-page A4 invoice (logo letterhead, status pill, billed-to, due date and terms, line items, totals, amount in words, payments with running balance, invoice-footer notices, page footer) and an A5 payment receipt per payment (receipt no `RCT-<invoice>-NN`, amount, words, balance after). `src/lib/documents/money.ts` holds NGN formatting, amount-in-words and the running-balance helper (tested).
- Logo comes from Farm.logoUrl, fetched in the browser and re-encoded to PNG (jsPDF cannot embed WebP); if the fetch fails the document renders with the farm name only. PDF text uses "NGN" because the built-in fonts have no naira sign.
- Sale page: PDF / Print / Share group on the invoice and on every payment row (`SaleDocuments.tsx`). Hidden for pending-approval and rejected sales. The brokerage fee is no longer printed on buyer invoices (it is internal).

## Release 18: traceability on invoices and receipts
- Invoice PDF has a Traceability box: farm/site, pond, batch code, stocking date, harvest date and live weight (from the sale's linked harvest), species, product and quantity. Anything missing prints "Not recorded" (never blank). External (brokered/aggregated) sales print the supply route and "Farm of origin: Not recorded". The invoice source line includes the sale type again.
- Receipts show the batch code. The sale page warns managers when the batch has no code or the sale has no linked harvest.
- Species is a constant (`DEFAULT_SPECIES` in `src/lib/documents/pdf.ts`) until Phase 5 adds species per batch; replace it then.

## Release 19: transfers
- Source may be Active or Harvesting (a partial harvest no longer blocks moving the remaining fish). The page and the action use the same available-fish formula (the page used to ignore prior deaths and harvest mortality).
- Cost split: `costSplitRatio` (`transfer-cost.ts`, tested). Grow-out defaults to weight (moved fish x average weight over source biomass); nursery always uses fish count. Harvested fish stay in the denominator, so a transfer after a partial harvest no longer moves the cost of fish already sold.
- Weight sanity check (<0.6x or >1.6x the source's estimated weight asks for confirmation); resting destination needs an audited reason (`resting_override_transfer`); new batch inherits the cohort code with `-T<n>` and the ration factor.
- When the last fish are moved the source is closed out automatically (`computeCloseOut`, audited `auto_close_after_transfer`); if that fails the transfer stands and the manager closes it by hand.
- Close-out survival counts only fish that died (moved or sold fish survived), instead of treating transferred fish as lost.

## Release 20: audit fixes (High findings)
- **Lagos day**: `todayFarm()` (`utils/date.ts`) replaces `todayUTC` and `new Date()` day maths everywhere; "today", day numbers and task dates follow the Lagos calendar, not UTC.
- **Double submit**: every receipt/log/growth/onboard/backfill/buyer form has a busy guard. Input receipts have a duplicate check (same vendor, item, quantity, price within 15 min, or a reused receipt number) with a "Record anyway" confirm.
- **Feed price**: the receipt form recomputes the price when the unit changes (bag = per-kg price x kg per bag).
- **Deaths**: a daily log with deaths above max(10, 5% of fish left) asks for confirmation (`DEATHS_CHECK`); more than the fish left is blocked (`deaths-check.ts`). A growth check's deaths-to-date can no longer be lower than the logged deaths (it is raised and the person is told).
- **One headcount**: `onboardingLoss()` (stocked minus counted survivors, or prior deaths if larger) is used by baseline, projection, close-out, chart and transfers; projection now uses `getBatchBaseline().survivors`. No data fix needed: the three onboarded batches that had survivors below stocked now read correctly.
- **Close-out revenue** excludes pending and rejected sales. **Credit**: limit check only for credit terms, locks the buyer row, counts invoices awaiting approval; approval re-checks credit, locks the sale row, and records the cash payment with a reference. A limit of 0 still means "no limit set" and is now labelled that way (buyers list, buyer page, sale form). Credit limit changes audit before and after.
- **Batch deletion**: any batch with logs, checks, transfers, children, sales, harvests, receipts or costs is archived, never hard-deleted; the delete is guarded.
- **Resting override** on new batches needs a reason (>= 5 characters, audited). Cohort code is dated by the stocking date and unique.
- **Harvest and pond-side sales** ask for confirmation when the average fish weight is far from the latest weigh-in (`WEIGHT_CHECK`; final 0.6-1.6x, partial 0.5-2.5x). After a harvest that leaves almost no fish the form suggests closing the batch (it does not close automatically, so sales can still be entered).
- **Lists**: sales (50/page), expenses (100/page) and inputs (50/page) paginate; totals come from database aggregates over everything in scope.
- **Factory reset removed**: it could not run in production (foreign keys) and also deleted audit rows. Use a Neon branch/restore instead.
- **Cron**: `runOncePerDay()` claims the day, runs the job and releases the claim if it fails (errors appear in the response); invoices become overdue after the due day (Lagos), not on it. Queued WhatsApp messages older than 24 h are marked failed instead of being sent late.
- **Offline queue**: entries carry the user id; `QueueOwner` (signed-in layout) sets the owner and syncs in the background on every page. Entries queued before this release are claimed by the first user who opens the app. `/sync` offers "Confirm and resend" for held-back records (duplicate, weight, deaths, oversell with a reason).
- Not done (R21): alert de-duplication, shared-cost drift, maker-checker on sale approval, Float money, sequential invoice numbers.

## Release 21: audit fixes (Medium findings) and weight-only sales
- **Sold by weight**: fish count is optional on harvests, pond-side sales and "No harvest linked" (`fish-count.ts`). When blank it is estimated from the batch's latest average weight (capped at the fish left) and the harvest note says so; count and weight-plausibility checks apply only to counted figures. Pond 003's 199 kg sale: open the sale and press "Record partial harvest" with the count blank.
- **Alerts**: not raised again while an unacknowledged alert of the same type is open for the batch (or one was raised in the last 6 h); one missed-log alert per batch, meal and day.
- **Chart FCR** uses the performance service (harvested and transferred fish accounted for).
- **Utilities**: the changeover day (old batch closes, pond restocked the same day) is billed once, to the new batch (`computeFixedBills`, `activeOn`). Shared-cost biomass split uses the weight on the expense date, not today's.
- **Attendance**: a second check-in tap keeps the first time.
- **Supplier payments**: receipt row locked, no future dates, duplicate check with "Record it" confirm.
- **Closed batches**: a corrected or voided receipt refreshes the stored close-out (`computeCloseOut(..., { refresh: true })`, audited).
- **Tasks**: pond/batch must belong to the site; completion needs a Cloudinary photo URL and is race-safe. Backfilled batches no longer get a pile of past-due weigh tasks.
- **Memos**: `memo-access.ts` decides who sees a thread (role, creator, site); applied to the list, messages, replies, read marks, reactions and the unread count; message bodies validated.
- **Admin**: managers are limited to their own sites for ponds, rates and resting overrides; override needs a reason (>= 5 chars) and is audited with the before state; saving the same rate twice no longer stacks rows.
- **Onboarding**: records a single-fish "sample" (no fabricated precision); survivors cannot exceed fish stocked; weight sanity limit.
- **Accounts**: temporary-PIN accounts can do nothing but change the PIN (pages, actions and APIs); admin create/reset reject weak PINs; changing a PIN signs out every other device; a stale token is refused after 30 min of database trouble (was: kept for ever).
- **Feed re-evaluate** writes before/after for every changed log into its audit row.
- **Forms**: no risky defaults (price per kg, fish count, start weight, first buyer/batch/vendor/pond/feed); terms cannot be cleared into a cash sale by accident.
- **Batch page** uses the batch's own cycle length (nursery 42 d, grow-out 133 d); phase markers only on the standard plan.
- **Headers**: nosniff, frame-deny, referrer, HSTS, permissions policy (no CSP yet: needs a tested allow-list).
- **Audit** rows for daily logs, growth checks, sale reject/delete are written in the same transaction as the change.
- **CSV import**: proper CSV parser, every row validated first, all-or-nothing, names already on file skipped, row-level errors.
- **Accessibility**: `AutoLabels` links bare labels to their field; low-contrast hint text darkened. WhatsApp help reply no longer promises unimplemented pond-code lookup.
- **Farm settings** explains why there is no factory reset.
- Still open: Float money to Decimal and sequential invoice numbers (need a migration run by the owner), CSP, 3 batches without cohort codes (data), WhatsApp provider.

## Release 22: logo upload and cohort codes
- Uploads: `max_file_size` is no longer part of the signed parameters (Cloudinary does not sign it, so every signed upload failed with "Invalid Signature"). The 5 MB limit is enforced in the browser instead.
- Batches page: owners/managers see "Assign codes" when batches have no cohort code; `assignMissingCohortCodes` gives each `C-yymmdd-POND` (suffix -2, -3 on clashes), audited. `buildCohortCode` (`lib/cohort-code.ts`) is shared with `createBatch`.

## Release 23: estimated fish counts made safe
- A count estimated from weight is refused when the latest weigh-in is over 14 days old or the estimate would be 90%+ of the fish left (`COUNT_NEEDED`: enter a count or record a growth check). Found on Pond 003: a 2 g weigh-in from day 28 turned a 199 kg sale into about 99,500 fish, capped at all 4,500, which emptied the batch.
- `correctHarvestFishCount` (managers/owners, audited): the sale page shows the harvest's fish count with a Correct form (open by default when the count was estimated). Weight and sales are untouched; the fish remaining update.
- A batch shows "Harvesting" after any partial harvest. That is by design; it returns to normal only through close-out.

## Release 24: sequential invoice numbers and money guards (migration `20261224010000_invoice_counter_and_money_checks`)
- Invoice numbers are `INV-<year>-0001`, per farm and year, from the `InvoiceCounter` table, allocated inside the sale transaction (no gaps, no repeats; a failed sale does not use a number). Existing random numbers are kept. Receipt numbers follow (`RCT-2026-0001-01`).
- Money stays `Float` in the schema on purpose: converting 77 columns to `Decimal` would change the arithmetic at hundreds of call sites for no visible gain at farm amounts. Instead every amount is rounded to the kobo where it is written (`finance/money.ts`: sale totals and lines, payments, input receipts, receipt payments, expenses), and the database refuses impossible values (CHECK constraints: no negative totals, paid never above total, payments and expenses above zero).
- Run order: `prisma migrate deploy` first (it only adds a table and constraints, so the old code keeps working), then deploy the code. Tested on a Neon branch copy of production (`r24-migration-test`): migration applies, the counter returns 1, 2, 3 and restarts each year, and the constraint rejects an overpaid sale.

## Release 25: four-eyes on sale approval and guard tests
- `approveSale` refuses when the approver is the person who recorded the sale (read from the audit trail; sales with no recorded maker are unaffected). Normally only farm hands' sales wait for approval and farm hands cannot approve, so this covers a hand later promoted to manager.
- New tests with a mocked database: fish-count estimation (stale weigh-in, nearly-all-fish estimate, no weight) and the daily-log and harvest guards (missing batch, wrong site, closed batch, future or pre-stocking date, deaths check, overcount, duplicate, grade weights).

## Release 26: security headers, weigh-task matching, weighted FCR, break-even
- CSP now ships the directives that cannot break the app: `frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests`. A `script-src` allow-list is NOT set: Next's inline scripts need per-request nonces and the Cloudinary hosts need testing, and a wrong policy would break the app on the farm.
- A growth check completes only the single nearest "Day N" weigh task (within 4 days, ties to the earlier one) via `pickWeighTask`, so weekly nursery checks no longer tick off two tasks.
- Analytics average FCR is weighted by kg harvested (`weightedMean`), and a new Break-even Price card shows total cost per kg harvested for batches closed in the period.

## Release 27: reset script (`scripts/reset-operational-data.sql`)
- Replaces the removed in-app factory reset. Run by hand in the Neon SQL editor, one transaction, refuses to run until `'NO'` is changed to `'YES-RESET-GUSTO'`, leaves the audit log in place and adds a `reset_operational_data` entry with the counts it removed.
- Removes batches and everything under them, sales, payments, input receipts, expenses, shared expenses and invoice counters. Keeps farm, sites, ponds and rates, users, vendors, buyers, feed products, settings, task templates, memos, attendance, WhatsApp messages and non-batch tasks.
- Tested on a Neon branch copy of production: refused with the guard at NO (nothing changed); with YES it cleared 7 batches, 2 sales and the rest, kept 15 ponds, 5 users, 3 buyers, 3 vendors and 7 feed products, and added the audit entry.

## Release 28: tests for the sale-creation path (`sale-create.test.ts`)
- 23 tests of `createSale` against a stand-in database: cash, credit and farm-hand statuses, kobo-rounded totals, invoice numbers in order, and that a sale refused for overselling, duplication or credit limit never takes an invoice number. Also stock override rules, access and cross-farm buyer checks, offline retries, and pond-side sales (harvest recorded, linked, batch set to harvesting).
- Checked by breaking the code on purpose (approval skipped, counter taken too early, pending approvals ignored in the credit check): each break made tests fail.
- Not covered: that the real database rolls back a failed sale's invoice number. That is the database's transaction guarantee, shown on a Neon branch copy in Release 24.

## Release 38: payment reversal and expense receipt photos
- *Payment reversal* (sales and vendor receipts): Manager/Owner reverse a payment with a reason (3+ characters). The payment is kept (`reversedAt`, `reversedById`, `reverseReason` on `Payment` and `InputPayment`), never deleted. The sale or receipt `paidAmount` and status are recomputed from the payments that still count (`remainingPaid`), so the cached balance cannot drift. Sale row is locked `FOR UPDATE`; double reversal returns 409. Pure rules in `src/lib/finance/payment-reversal.ts`; services `reverseSalePayment` (sale.service) and `reverseReceiptPayment` (receipt.service); actions in `src/app/actions/payment-reversal.ts`. Reversed payments are excluded from analytics cash collected, the duplicate-payment check, the invoice PDF and receipts, and are listed under "Reversed payments (not counted)" on the sale page. An overdue invoice that is reversed back to unpaid is re-flagged by the PM cron. Audited as `Payment.reverse` / `InputReceipt.payment_reverse`.
- *Expense receipt photos*: `Expense.receiptUrl`. Upload reuses `ImageUploader` (compressed before upload, Cloudinary). The server accepts only https `res.cloudinary.com/<cloud>/` links (`receipt-photo.ts`). Author or manager can add or replace a photo (any status except rejected, also after approval); only Manager/Owner can remove it; every change is audited and shown in the expense history. List rows show a paperclip. Photos need a connection (not queued offline).
- Migration `20261230010000_payment_reversal_and_receipt_photos` (additive, 7 nullable columns). Test on a Neon branch first.
- Known gaps found while reviewing (not built): an approved sale cannot be corrected or voided; a harvest weight cannot be corrected; expenses, check-in and tasks are not queued offline; no customer statement or lump-sum payment across invoices; no accountant export; no error monitoring or cron-miss alert.

## Release 39: invoice letterhead
- `letterhead()` in `src/lib/documents/pdf.ts` now stacks the logo (boxed 56 x 22 mm, aspect kept) above the farm name and location, for invoices and receipts. The INVOICE title, number and status pill stay on the right. No data change.

## Release 40: void an approved sale, correct a harvest weight
- *Void sale* (`voidSale`, `src/server/services/sale-void.service.ts`; rules in `src/lib/finance/sale-void.ts`): Manager/Owner, reason required, only UNPAID/PARTIAL/PAID/OVERDUE sales. Live payments must be reversed first (Release 38), so money is never silently dropped. The sale is kept (invoice number stays used) as status REJECTED with `rejectionReason = "Voided: <reason>"`, so revenue, oversell, credit and overdue checks already ignore it; the sale page shows "Voided". A pond-side harvest created only for that sale (method `pond-side`, no other live sale, no harvest costs) is removed and the batch goes back from HARVESTING to ACTIVE if it has no other harvest; a normally recorded harvest is kept. A closed batch's stored close-out is refreshed. To correct a wrong invoice: void it, then enter a new sale. Audited as `Sale.void` and `HarvestEvent.remove_with_voided_sale`.
- *Correct harvest weight* (`correctHarvestWeight`): Manager/Owner, reason required. Grade lines scale to the new total (rounding on the first line); average weight recomputed. Cannot go below the weight already invoiced on that harvest, nor drop the batch below everything invoiced (1% / 0.5 kg tolerance). Average weight outside the plausible range against the latest weigh-in asks for confirmation (`WEIGHT_CHECK`). Closed batch: close-out refreshed; archived: refused. Audited as `HarvestEvent.correct_weight`. UI: new Harvests card on the batch page, and the sale page for the linked harvest.
- No migration.
- Still open: expenses, check-in and task creation are not queued offline; no cron-miss alert or error monitoring; no accountant export; no customer statement or lump-sum payment across invoices.

## Release 41: offline expenses and check-in, monitoring, accountant export, customer statement
- *Offline*: expenses (`POST /api/expenses`, `recordExpense`) and check-in/out (`POST /api/attendance`) use the same offline queue as other writes (Idempotency-Key becomes `Expense.clientId`, unique; another user cannot reuse a key). Check-in keeps the phone's time when it is not more than 2 minutes ahead and not older than 36 hours (`device-time.ts`). The Sync page shows friendly names. Task creation is still online only.
- *Monitoring*: both crons call `raiseCronAlerts()`; a missed AM (due after 11:00 UTC) or PM (after 20:00 UTC) run raises one `SYSTEM_CHECK` alert per farm per 20 h, shown on the Alerts page. `GET /api/health?check=cron` returns 503 listing missing runs: point an uptime monitor (UptimeRobot, BetterStack) at `https://<app>/api/health?check=cron`. Because the crons only run twice a day, a monitor is what catches a day where neither ran. Optional env `ERROR_WEBHOOK_URL` (https, e.g. Slack or Discord incoming webhook): unhandled server errors are posted, throttled to one per error per 5 min, with database URLs and bearer tokens removed.
- *Accountant export* (Finance > Exports, Manager/Owner, audited): CSV for sales, payments, vendor receipts, expenses, and receivables, for a date range (default year to date, max 5 years, 50,000 rows). Voided, rejected and reversed rows are included and labelled, with a "counts" column. Text starting with `=`, `+`, `-`, `@` is prefixed with `'` so spreadsheets do not run it. UTF-8 with BOM for Excel.
- *Customer statement and lump-sum payment* (buyer page): a payment from a buyer is spread over open invoices, oldest due date first, one payment row and receipt per invoice (`recordBuyerPayment`, `POST /api/buyer-payments`, Manager/Owner, offline-queue safe, each row keyed `<key>:<saleId>`). More than is owed is refused. The statement PDF (last 12 months, opening balance, invoices, payments, aging) is built in the browser. Fixed: the buyer page counted pending, rejected and voided sales in "total" and "outstanding".
- Migrations (run before pushing to main): `20261231010000_expense_client_id` (column plus unique index) and `20261231020000_system_check_alert` (enum value; Postgres cannot use a new enum value in the same transaction that adds it, which is fine here as nothing uses it in the migration).
- Still open: backup retention (confirm the Neon history window covers what you need); task creation offline; the statement is not saved server-side (it is rebuilt each time).

## Release 42: QR code on invoices for the traceability check
- Invoices print a QR ("Scan to verify this invoice", no further text) under the traceability box. It opens `/verify/<code>`, a public page (outside the login; `/verify` is excluded in `src/middleware.ts`, `noindex`).
- The code is `<saleId>.<HMAC signature>` signed with `AUTH_SECRET` (`src/lib/verify-code.ts`), so it cannot be guessed or built for another invoice, and no migration is needed. If `AUTH_SECRET` were ever rotated, QR codes on invoices already printed would stop verifying.
- The page shows only: farm, invoice number and date, species, quantity, and where the fish came from (site, pond, batch code, stocked, harvest date and weight; "Not recorded" where missing; external sales say they were not produced on the farm). Never prices, payments or buyer details. Voided or rejected invoices show "This invoice has been voided"; pending approval shows not verified.
- The QR is drawn as vector squares (`src/lib/documents/qr.ts`, library `qrcode-generator`) from the browser's own address, so it points at whichever domain the invoice was downloaded from. Download invoices from the live site, not a preview URL. Invoices downloaded before this release have no QR.
- Fixed: with no logo the invoice number crossed the divider and the status pill overlapped the date (letterhead from Release 39). The divider now stays below them.
- No migration. New dependency: `qrcode-generator`.

## Release 46: weigh-in no longer blocks feed logging (chase, don't block)
- Why: the old gate refused new feed logs two days after a missed weigh-in, so feeding went unrecorded and feed use, cost and FCR were understated (pond 005 stopped logging 27 to 30 Dec). Feeding itself was never blocked, only the record.
- Now: `submitLog` never consults the weigh-in. States: OK, DUE_SOON, DUE_TODAY, OVERDUE (1-4 days late), STALE (5+ days late; `WEIGH_STALE_DAYS`). The banner on the batch and log pages and the dashboard panel say "Keep logging feed as usual". The manager override (action, button, audit entries named `weigh_in_override`) is removed; old audit rows stay.
- Alerts: the AM cron (`raiseWeighInAlerts`) raises one `WEIGH_IN_OVERDUE` Warning per batch when overdue, escalates once to Critical at 5 days (closing the warning), and closes open ones once the batch is weighed. Shown on the Alerts page like other batch alerts.
- Ration while late: the weight used for the ration is estimated from the last weigh-in and stops growing at the weigh-in due day (`maxHorizonDays = weighInterval(stage)`: 14 days grow-out, 7 nursery), so the ration cannot keep climbing on old data. Grow-out behaves as before; nursery stops extrapolating after 7 days instead of 14.
- Migration `20261231030000_weigh_in_alert` (adds enum value `WEIGH_IN_OVERDUE`). Run it before the push to main.
- Not built (discussed): weigh-in as part of sorting with counts per size group; one weigh-and-sort day per site.
