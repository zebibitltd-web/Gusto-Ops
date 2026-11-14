#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Preflight"
if git status --porcelain | grep -vE '^\?\?' | grep -q .; then
  echo "✗ Working tree has modified tracked files. Commit or stash first."
  exit 1
fi

CURRENT_BRANCH=$(git branch --show-current)
if [ "$CURRENT_BRANCH" = "main" ]; then
  git checkout -b feat/batch-a-operations
  echo "  ✓ Created branch feat/batch-a-operations"
elif [ "$CURRENT_BRANCH" != "feat/batch-a-operations" ]; then
  echo "✗ Switch to main."
  exit 1
fi

echo "▶ 1. Updating Schema for Feed Deduction"
cat > prisma/schema.prisma << 'EOF_SCHEMA'
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")
  directUrl = env("DIRECT_URL")
}

model Farm {
  id             String            @id @default(cuid())
  name           String
  location       String?
  timezone       String            @default("Africa/Lagos")
  createdAt      DateTime          @default(now())
  sites          Site[]
  users          User[]
  buyers         Buyer[]
  feedProducts   FeedProduct[]
  configs        Config[]
  notices        Notice[]
  messageTemplates MessageTemplate[]
  vendors        Vendor[]
}

model Site {
  id            String          @id @default(cuid())
  farmId        String
  farm          Farm            @relation(fields: [farmId], references: [id])
  code          String
  name          String
  address       String?
  active        Boolean         @default(true)
  createdAt     DateTime        @default(now())
  ponds         Pond[]
  users         User[]
  siteAccess    SiteAccess[]
  vendors       Vendor[]
  inputs        InputReceipt[]
  tasks         Task[]
  taskTemplates TaskTemplate[]
  memos         Memo[]
  attendance    AttendanceLog[]
  @@unique([farmId, code])
  @@index([farmId, active])
}

model SiteAccess {
  id     String @id @default(cuid())
  userId String
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)
  siteId String
  site   Site   @relation(fields: [siteId], references: [id], onDelete: Cascade)
  @@unique([userId, siteId])
}

model Pond {
  id            String         @id @default(cuid())
  siteId        String
  site          Site           @relation(fields: [siteId], references: [id])
  code          String
  lengthFt      Float
  widthFt       Float
  depthFt       Float
  surfaceM2     Float
  volumeM3      Float
  batches       Batch[]
  taskTemplates TaskTemplate[]
  tasks         Task[]
  @@unique([siteId, code])
}

enum Role {
  OWNER
  MANAGER
  FARM_HAND
}

model User {
  id             String        @id @default(cuid())
  farmId         String
  farm           Farm          @relation(fields: [farmId], references: [id])
  siteId         String
  site           Site          @relation(fields: [siteId], references: [id])
  name           String
  phone          String        @unique
  role           Role
  pinHash        String
  mustChangePin  Boolean       @default(true)
  whatsappPhone  String?
  whatsappOptIn  Boolean       @default(true)
  active         Boolean       @default(true)
  createdAt      DateTime      @default(now())
  logs           DailyLog[]
  checks         GrowthCheck[]
  harvests       HarvestEvent[]
  payments       Payment[]
  messages       WhatsAppMessage[]
  siteAccess     SiteAccess[]
  assignedTasks  Task[]        @relation("TaskAssignee")
  completedTasks Task[]        @relation("TaskCompleter")
  tasksCreated   Task[]        @relation("TaskCreator")
  memosSent      Memo[]        @relation("MemoFrom")
  memosReceived  Memo[]        @relation("MemoTo")
  attendance     AttendanceLog[]
}

enum BatchStatus {
  ACTIVE
  HARVESTING
  CLOSED
  ARCHIVED
}

model Batch {
  id                 String           @id @default(cuid())
  pondId             String
  pond               Pond             @relation(fields: [pondId], references: [id])
  stockingDate       DateTime
  fingerlingsStocked Int
  fishTransferredOut Int @default(0)
  avgStartWeightG    Float
  feedBrand          String
  proteinPct         Float
  status             BatchStatus      @default(ACTIVE)
  closedAt           DateTime?
  parentBatchId      String?
  parentBatch        Batch?           @relation("BatchLineage", fields: [parentBatchId], references: [id])
  children           Batch[]          @relation("BatchLineage")
  createdAt          DateTime         @default(now())
  logs               DailyLog[]
  checks             GrowthCheck[]
  harvests           HarvestEvent[]
  costs              CostRecord[]
  sales              Sale[]
  alerts             Alert[]
  closeOut           BatchCloseOut?
  inputReceipts      InputReceipt[]
  tasks              Task[]
  onboarding         BatchOnboarding?
  transfersOut       BatchTransfer[]  @relation("TransfersOut")
  transfersIn        BatchTransfer[]  @relation("TransfersIn")
  @@index([pondId, status])
}

model BatchOnboarding {
  id                String   @id @default(cuid())
  batchId           String   @unique
  batch             Batch    @relation(fields: [batchId], references: [id], onDelete: Cascade)
  onboardedAt       DateTime @default(now())
  actualDayNumber   Int
  actualMeanWeightG Float
  actualSurvivors   Int
  priorFeedKg       Float    @default(0)
  priorDeaths       Int      @default(0)
  priorRevenue      Float    @default(0)
  notes             String?
  onboardedById     String
}

model BatchTransfer {
  id            String   @id @default(cuid())
  fromBatchId   String
  fromBatch     Batch    @relation("TransfersOut", fields: [fromBatchId], references: [id], onDelete: Cascade)
  toBatchId     String
  toBatch       Batch    @relation("TransfersIn", fields: [toBatchId], references: [id], onDelete: Cascade)
  transferDate  DateTime
  fishCount     Int
  totalWeightKg Float
  avgWeightG    Float
  reason        String?
  recordedById  String
  createdAt     DateTime @default(now())
  @@index([fromBatchId])
  @@index([toBatchId])
}

enum Meal {
  AM
  PM
}

model DailyLog {
  id            String    @id @default(cuid())
  batchId       String
  batch         Batch     @relation(fields: [batchId], references: [id], onDelete: Cascade)
  date          DateTime  @db.Date
  meal          Meal
  pelletSizeMm  Float
  feedTargetKg  Float
  feedActualKg  Float?
  feedProductId String?
  feedProduct   FeedProduct? @relation(fields: [feedProductId], references: [id])
  flowHp        Float?
  ph            Float?
  tanMgL        Float?
  doMgL         Float?
  waterTempC    Float?
  deaths        Int       @default(0)
  notes         String?
  photoUrl      String?
  enteredById   String
  enteredBy     User      @relation(fields: [enteredById], references: [id])
  enteredAt     DateTime  @default(now())
  syncedAt      DateTime?
  @@unique([batchId, date, meal])
  @@index([batchId, date])
}

model GrowthCheck {
  id                String   @id @default(cuid())
  batchId           String
  batch             Batch    @relation(fields: [batchId], references: [id], onDelete: Cascade)
  dayNumber         Int
  sampleSize        Int      @default(20)
  meanWeightG       Float
  sdG               Float?
  individualWeights Json?
  deathsToDate      Int
  checkedById       String
  checkedBy         User     @relation(fields: [checkedById], references: [id])
  checkedAt         DateTime @default(now())
  @@unique([batchId, dayNumber])
}

enum HarvestType {
  PARTIAL
  FINAL
}

model HarvestEvent {
  id                    String         @id @default(cuid())
  clientId              String?        @unique
  batchId               String
  batch                 Batch          @relation(fields: [batchId], references: [id])
  date                  DateTime
  type                  HarvestType
  method                String?
  fishCount             Int
  liveWeightKg          Float
  deliveredWeightKg     Float?
  avgWeightG            Float
  harvestMortalityCount Int            @default(0)
  cullWeightKg          Float          @default(0)
  notes                 String?
  photoUrl              String?
  enteredById           String
  enteredBy             User           @relation(fields: [enteredById], references: [id])
  approvedById          String?
  approvedAt            DateTime?
  lines                 HarvestLine[]
  sales                 Sale[]
  costs                 HarvestCost[]
  createdAt             DateTime       @default(now())
  @@index([batchId, date])
}

model HarvestLine {
  id        String       @id @default(cuid())
  harvestId String
  harvest   HarvestEvent @relation(fields: [harvestId], references: [id], onDelete: Cascade)
  gradeCode String
  count     Int
  weightKg  Float
  unitPrice Float
  lineTotal Float
}

model HarvestCost {
  id        String       @id @default(cuid())
  harvestId String
  harvest   HarvestEvent @relation(fields: [harvestId], references: [id], onDelete: Cascade)
  category  String
  amount    Float
  note      String?
}

model Buyer {
  id          String @id @default(cuid())
  farmId      String
  farm        Farm   @relation(fields: [farmId], references: [id])
  name        String
  phone       String?
  type        String
  creditLimit Float  @default(0)
  sales       Sale[]
}

enum SaleStatus {
  PENDING_APPROVAL
  UNPAID
  PARTIAL
  PAID
  OVERDUE
  REJECTED
}

model Sale {
  id               String        @id @default(cuid())
  clientId         String?       @unique
  batchId          String
  batch            Batch         @relation(fields: [batchId], references: [id])
  harvestId        String?
  harvest          HarvestEvent? @relation(fields: [harvestId], references: [id])
  buyerId          String
  buyer            Buyer         @relation(fields: [buyerId], references: [id])
  invoiceNo        String        @unique
  date             DateTime
  totalAmount      Float
  paidAmount       Float         @default(0)
  paymentTermsDays Int           @default(0)
  status           SaleStatus    @default(UNPAID)
  dueDate          DateTime
  approvedById     String?
  approvedAt       DateTime?
  rejectionReason  String?
  lines            SaleLine[]
  payments         Payment[]
  createdAt        DateTime      @default(now())
  @@index([status, dueDate])
  @@index([buyerId])
}

model SaleLine {
  id        String @id @default(cuid())
  saleId    String
  sale      Sale   @relation(fields: [saleId], references: [id], onDelete: Cascade)
  gradeCode String
  weightKg  Float
  unitPrice Float
  lineTotal Float
}

model Payment {
  id           String   @id @default(cuid())
  clientId     String?  @unique
  saleId       String
  sale         Sale     @relation(fields: [saleId], references: [id])
  date         DateTime
  amount       Float
  method       String
  reference    String?
  recordedById String
  recordedBy   User     @relation(fields: [recordedById], references: [id])
  createdAt    DateTime @default(now())
  @@index([saleId])
}

model CostRecord {
  id        String   @id @default(cuid())
  batchId   String
  batch     Batch    @relation(fields: [batchId], references: [id])
  category  String
  amount    Float
  note      String?
  date      DateTime
  createdAt DateTime @default(now())
}

model FeedProduct {
  id         String @id @default(cuid())
  farmId     String
  farm       Farm   @relation(fields: [farmId], references: [id])
  name       String
  brand      String
  proteinPct Float
  kgPerBag   Float
  costPerKg  Float
  stockKg    Float  @default(0)
  pelletSizeMm Float
  inputReceipts  InputReceipt[]
  dailyLogs      DailyLog[]
}

enum VendorType {
  FINGERLING_SUPPLIER
  FEED_SUPPLIER
  MEDICATION
  CHEMICALS
  EQUIPMENT
  TRANSPORT
  ICE_PACKAGING
  OTHER
}

model Vendor {
  id        String         @id @default(cuid())
  farmId    String
  farm      Farm           @relation(fields: [farmId], references: [id])
  siteId    String?
  site      Site?          @relation(fields: [siteId], references: [id])
  name      String
  type      VendorType
  phone     String?
  email     String?
  address   String?
  notes     String?
  active    Boolean        @default(true)
  createdAt DateTime       @default(now())
  inputs    InputReceipt[]
  @@index([farmId, type])
  @@index([siteId])
}

enum InputItemType {
  FINGERLINGS
  FEED
  MEDICATION
  CHEMICALS
  EQUIPMENT
  PACKAGING
  ICE
  TRANSPORT
  OTHER
}

enum InputPaymentStatus {
  UNPAID
  PARTIAL
  PAID
}

model InputReceipt {
  id            String             @id @default(cuid())
  clientId      String?            @unique
  siteId        String
  site          Site               @relation(fields: [siteId], references: [id])
  vendorId      String
  vendor        Vendor             @relation(fields: [vendorId], references: [id])
  batchId       String?
  batch         Batch?             @relation(fields: [batchId], references: [id])
  itemType      InputItemType
  itemName      String
  quantity      Float
  unit          String
  unitPrice     Float
  totalAmount   Float
  deliveryDate  DateTime
  receiptNo     String?
  paymentStatus InputPaymentStatus @default(UNPAID)
  paidAmount    Float              @default(0)
  notes         String?
  photoUrl      String?
  recordedById  String
  recordedAt    DateTime           @default(now())
  isBackfill    Boolean            @default(false)
  backfilledAt  DateTime?
  source        String             @default("receipt")
  dueDate       DateTime?
  feedProductId String?
  feedProduct   FeedProduct? @relation(fields: [feedProductId], references: [id])
  payments      InputPayment[]
  @@index([siteId, deliveryDate])
  @@index([batchId])
  @@index([vendorId])
}

model InputPayment {
  id           String       @id @default(cuid())
  inputId      String
  input        InputReceipt @relation(fields: [inputId], references: [id], onDelete: Cascade)
  date         DateTime
  amount       Float
  method       String
  reference    String?
  recordedById String
  createdAt    DateTime     @default(now())
  @@index([inputId])
}

enum TaskType {
  WEIGH
  POND_CLEANING
  SORTING
  MEDICATION
  WATER_TEST
  FEED_DELIVERY
  EQUIPMENT_MAINTENANCE
  HARVEST_PREP
  CUSTOM
}

enum TaskStatus {
  PENDING
  IN_PROGRESS
  COMPLETED
  SKIPPED
  OVERDUE
}

enum RecurrenceRule {
  ONCE
  EVERY_N_DAYS
  WEEKLY
  MONTHLY
  BATCH_ANCHORED
}

model TaskTemplate {
  id            String         @id @default(cuid())
  siteId        String
  site          Site           @relation(fields: [siteId], references: [id])
  pondId        String?
  pond          Pond?          @relation(fields: [pondId], references: [id])
  title         String
  description   String?
  type          TaskType
  recurrence    RecurrenceRule
  intervalDays  Int?
  dayOfWeek     Int?
  dayOfMonth    Int?
  anchorDays    Int[]          @default([])
  leadTimeHours Int            @default(24)
  active        Boolean        @default(true)
  createdAt     DateTime       @default(now())
  tasks         Task[]
  @@index([siteId, active])
}

model Task {
  id             String        @id @default(cuid())
  templateId     String?
  template       TaskTemplate? @relation(fields: [templateId], references: [id])
  siteId         String
  site           Site          @relation(fields: [siteId], references: [id])
  pondId         String?
  pond           Pond?         @relation(fields: [pondId], references: [id])
  batchId        String?
  batch          Batch?        @relation(fields: [batchId], references: [id])
  title          String
  description    String?
  type           TaskType
  dueAt          DateTime
  assignedToId   String?
  assignedTo     User?         @relation("TaskAssignee", fields: [assignedToId], references: [id])
  status         TaskStatus    @default(PENDING)
  completedAt    DateTime?
  completedById  String?
  completedBy    User?         @relation("TaskCompleter", fields: [completedById], references: [id])
  notes          String?
  photoUrl       String?
  reminderSentAt DateTime?
  createdAt      DateTime      @default(now())
  createdById    String?
  createdBy      User?         @relation("TaskCreator", fields: [createdById], references: [id])
  updatedAt      DateTime      @updatedAt @default(now())
  @@unique([templateId, dueAt])
  @@index([siteId, status, dueAt])
  @@index([assignedToId, status])
  @@index([batchId, dueAt])
}

enum AlertType {
  PH_FLOW_INADEQUATE
  TAN_HIGH
  DO_LOW
  MORTALITY_SPIKE
  MISSED_LOG
  OVERDUE_RECEIVABLE
  BIOMASS_GAP
  GROWTH_LAG
  LOW_FEED_STOCK
  HARVEST_PRICE_DEVIATION
}

enum Severity {
  INFO
  WARNING
  CRITICAL
}

model Alert {
  id               String    @id @default(cuid())
  batchId          String?
  batch            Batch?    @relation(fields: [batchId], references: [id], onDelete: SetNull)
  type             AlertType
  severity         Severity
  message          String
  thresholdValue   Float?
  actualValue      Float?
  acknowledgedById String?
  acknowledgedAt   DateTime?
  createdAt        DateTime  @default(now())
}

model BatchCloseOut {
  id                  String   @id @default(cuid())
  batchId             String   @unique
  batch               Batch    @relation(fields: [batchId], references: [id], onDelete: Cascade)
  closeDate           DateTime
  totalHarvestedKg    Float
  totalRevenue        Float
  totalCost           Float
  finalFcr            Float
  finalSurvivalPct    Float
  costPerKg           Float
  breakEvenPrice      Float
  reconciliationGapKg Float
  closedById          String
  approvedById        String?
  approvedAt          DateTime?
  createdAt           DateTime @default(now())
}

model Config {
  id        String @id @default(cuid())
  farmId    String
  farm      Farm   @relation(fields: [farmId], references: [id])
  key       String
  valueJson Json
  @@unique([farmId, key])
}

model AuditLog {
  id         String   @id @default(cuid())
  entity     String
  entityId   String
  action     String
  beforeJson Json?
  afterJson  Json?
  userId     String?
  ip         String?
  createdAt  DateTime @default(now())
  @@index([entity, entityId])
}

enum WhatsAppDirection {
  INBOUND
  OUTBOUND
}

enum WhatsAppStatus {
  QUEUED
  SENT
  DELIVERED
  READ
  FAILED
}

model WhatsAppMessage {
  id           String            @id @default(cuid())
  userId       String?
  user         User?             @relation(fields: [userId], references: [id])
  direction    WhatsAppDirection @default(OUTBOUND)
  toPhone      String
  kind         String
  templateName String?
  body         String
  payload      Json?
  status       WhatsAppStatus    @default(QUEUED)
  attempts     Int               @default(0)
  lastError    String?
  providerId   String?
  batchId      String?
  alertId      String?
  sentAt       DateTime?
  createdAt    DateTime          @default(now())
  nextRetryAt  DateTime          @default(now())
  @@index([status, nextRetryAt])
  @@index([toPhone, createdAt])
}

model CronRun {
  id        String   @id @default(cuid())
  job       String
  dateKey   String
  createdAt DateTime @default(now())
  @@unique([job, dateKey])
}

model AlertDelivery {
  id        String         @id @default(cuid())
  alertId   String
  channel   String
  recipient String
  status    WhatsAppStatus
  createdAt DateTime       @default(now())
  @@unique([alertId, channel, recipient])
}

enum NoticeType {
  DASHBOARD_BANNER
  LOGIN_NOTICE
  SALES_NOTICE
  INVOICE_FOOTER
  BUYER_WHATSAPP
}

enum Audience {
  ALL
  MANAGER
  FARM_HAND
  OWNER
  BUYER
}

model Notice {
  id          String     @id @default(cuid())
  farmId      String
  farm        Farm       @relation(fields: [farmId], references: [id])
  type        NoticeType
  title       String
  body        String
  audience    Audience   @default(ALL)
  active      Boolean    @default(true)
  startsAt    DateTime?
  endsAt      DateTime?
  createdAt   DateTime   @default(now())
  createdById String
  @@index([farmId, type, active])
}

model MessageTemplate {
  id        String   @id @default(cuid())
  farmId    String
  farm      Farm     @relation(fields: [farmId], references: [id])
  key       String
  channel   String   @default("whatsapp")
  body      String
  enabled   Boolean  @default(true)
  approved  Boolean  @default(false)
  updatedAt DateTime @updatedAt
  @@unique([farmId, key, channel])
}

model Memo {
  id           String   @id @default(cuid())
  fromUserId   String
  fromUser     User     @relation("MemoFrom", fields: [fromUserId], references: [id])
  toUserId     String?
  toUser       User?    @relation("MemoTo", fields: [toUserId], references: [id])
  siteId       String
  site         Site     @relation(fields: [siteId], references: [id])
  title        String
  body         String
  readAt       DateTime?
  createdAt    DateTime @default(now())
  @@index([toUserId, readAt])
  @@index([fromUserId, createdAt])
}

model AttendanceLog {
  id           String   @id @default(cuid())
  userId       String
  user         User     @relation(fields: [userId], references: [id])
  siteId       String
  site         Site     @relation(fields: [siteId], references: [id])
  date         DateTime @db.Date
  checkInAt    DateTime?
  checkOutAt   DateTime?
  notes        String?
  recordedById String
  createdAt    DateTime @default(now())
  @@unique([userId, date])
  @@index([siteId, date])
}
EOF_SCHEMA

echo "  ▶ Generating migration for Feed Deduction..."
npx prisma migrate dev --name feed_deduction --skip-generate

echo "▶ 2. Updating Daily Log Service (Deduct Feed Stock)"
cat > src/server/services/daily-log.service.ts << 'EOF_LOG'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { plannedFeedForDay, recommendedFeedKg } from '@/lib/automation/feed';
import { evaluateWater } from '@/lib/automation/alerts';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { raiseAlerts } from './alerts.service';

export interface LogInput {
  batchId: string; date: string; meal: 'AM' | 'PM';
  feedProductId?: string;
  feedActualKg: number; ph?: number; tanMgL?: number; doMgL?: number; flowHp?: number;
  deaths: number; notes?: string; photoUrl?: string;
}

export async function submitLog(input: LogInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({
    where: { id: input.batchId }, include: { pond: true },
  });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

  const baseline = await getBatchBaseline(input.batchId);
  if (!baseline) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!baseline.hasBaseline && baseline.dayNumber > 7) {
    throw Object.assign(
      new Error(`Batch stocked ${baseline.dayNumber} days ago has no baseline. Complete onboarding first.`),
      { status: 428 },
    );
  }

  const existing = await prisma.dailyLog.findUnique({
    where: { batchId_date_meal: { batchId: input.batchId, date: new Date(input.date), meal: input.meal } },
    select: { deaths: true, feedActualKg: true, feedProductId: true },
  });
  const priorDeaths = existing?.deaths ?? 0;
  const priorFeed = existing?.feedActualKg ?? 0;
  const deathDelta = input.deaths - priorDeaths;
  const survivorsAfterToday = Math.max(baseline.survivors - deathDelta, 0);

  const day = baseline.dayNumber;
  const plan = plannedFeedForDay(day);
  const feedTarget = input.meal === 'AM' ? plan.amKg : plan.pmKg;

  const log = await prisma.$transaction(async (tx) => {
    // 1. Create or Update Log
    const l = await tx.dailyLog.upsert({
      where: { batchId_date_meal: { batchId: input.batchId, date: new Date(input.date), meal: input.meal } },
      create: {
        batchId: input.batchId, date: new Date(input.date), meal: input.meal,
        pelletSizeMm: plan.pelletMm, feedTargetKg: feedTarget, feedActualKg: input.feedActualKg,
        feedProductId: input.feedProductId ?? null,
        ph: input.ph ?? null, tanMgL: input.tanMgL ?? null, doMgL: input.doMgL ?? null,
        flowHp: input.flowHp ?? null, deaths: input.deaths, notes: input.notes ?? null,
        photoUrl: input.photoUrl ?? null, enteredById: userId, syncedAt: new Date(),
      },
      update: {
        feedActualKg: input.feedActualKg, ph: input.ph ?? null, tanMgL: input.tanMgL ?? null,
        doMgL: input.doMgL ?? null, flowHp: input.flowHp ?? null, deaths: input.deaths,
        notes: input.notes ?? null, photoUrl: input.photoUrl ?? null, syncedAt: new Date(),
        feedProductId: input.feedProductId ?? null,
      },
    });

    // 2. Deduct Feed from Inventory
    // If editing a log, we add back the old feed and subtract the new feed.
    // If there was a previous feed product but a NEW one is selected, we add back to the old one.
    if (existing?.feedProductId && existing.feedProductId !== input.feedProductId) {
      await tx.feedProduct.update({
        where: { id: existing.feedProductId },
        data: { stockKg: { increment: priorFeed } },
      });
    }

    if (input.feedProductId) {
      const adjustAmount = (existing?.feedProductId === input.feedProductId) 
        ? (input.feedActualKg - priorFeed) 
        : input.feedActualKg;

      if (adjustAmount !== 0) {
        await tx.feedProduct.update({
          where: { id: input.feedProductId },
          data: { stockKg: { decrement: adjustAmount } },
        });
      }
    }

    return l;
  });

  const drafts = evaluateWater(
    { ph: input.ph, tanMgL: input.tanMgL, doMgL: input.doMgL },
    day, input.deaths, survivorsAfterToday,
  );
  await raiseAlerts(input.batchId, drafts, { pondCode: batch.pond.code });
  await audit('DailyLog', log.id, 'upsert', userId, null, log);

  return {
    id: log.id, alerts: drafts.length,
    recommendedKg: recommendedFeedKg({ survivors: survivorsAfterToday, meanWeightG: baseline.meanWeightG, day }).kg,
    baselineStale: baseline.daysSinceBaseline > 21,
    daysSinceBaseline: baseline.daysSinceBaseline,
  };
}
EOF_LOG

echo "▶ 3. Updating Log API & Form for Feed Product"
cat > src/app/api/logs/route.ts << 'EOF_LOGROUTE'
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { submitLog } from '@/server/services/daily-log.service';

export const runtime = 'nodejs';

const schema = z.object({
  batchId: z.string(),
  date: z.string(),
  meal: z.enum(['AM', 'PM']),
  feedProductId: z.string().optional(),
  feedActualKg: z.number().nonnegative().max(100),
  ph: z.number().min(0).max(14).optional(),
  tanMgL: z.number().nonnegative().max(100).optional(),
  doMgL: z.number().nonnegative().max(30).optional(),
  flowHp: z.number().nonnegative().optional(),
  deaths: z.number().int().nonnegative().max(10000).default(0),
  notes: z.string().max(500).optional(),
  photoUrl: z.string().url().optional(),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await submitLog(p.data, scope.userId, scope.siteIds);
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
EOF_LOGROUTE

cat > "src/app/(app)/batches/[id]/log/page.tsx" << 'EOF_LOGPAGE'
import { LogForm } from '@/app/components/forms/LogForm';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';

export default async function LogPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const feeds = await prisma.feedProduct.findMany({
    where: { farmId: scope.farmId },
    orderBy: { name: 'asc' },
  });

  return (
    <div className="space-y-4 max-w-md animate-fade-in">
      <div className="page-header">
        <h1 className="page-title">Daily log</h1>
      </div>
      <LogForm batchId={id} feeds={feeds} />
    </div>
  );
}
EOF_LOGPAGE

cat > src/app/components/forms/LogForm.tsx << 'EOF_LOGFORM'
'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { compressImage } from '@/lib/utils/image';

interface FeedProduct {
  id: string; name: string; brand: string; pelletSizeMm: number; stockKg: number;
}

export function LogForm({ batchId, feeds }: { batchId: string; feeds: FeedProduct[] }) {
  const { submit, pending, online } = useOnlineMutation<{
    id: string; alerts: number; recommendedKg: number;
    baselineStale?: boolean; daysSinceBaseline?: number;
  }>('/api/logs');

  const [form, setForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    meal: 'AM' as 'AM' | 'PM',
    feedProductId: feeds[0]?.id ?? '',
    feedActualKg: '', ph: '', tanMgL: '', doMgL: '', flowHp: '', deaths: '0', notes: '',
  });
  const [photo, setPhoto] = useState<{ blob: Blob; preview: string } | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const selectedFeed = feeds.find(f => f.id === form.feedProductId);

  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    setCompressing(true);
    try { const blob = await compressImage(file); setPhoto({ blob, preview: URL.createObjectURL(blob) }); }
    catch { setMsg('Could not read image'); }
    finally { setCompressing(false); }
  }

  function removePhoto() { if (photo) URL.revokeObjectURL(photo.preview); setPhoto(null); }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await submit(
      {
        batchId, date: form.date, meal: form.meal,
        feedProductId: form.feedProductId || undefined,
        feedActualKg: Number(form.feedActualKg) || 0,
        ph: form.ph ? Number(form.ph) : undefined,
        tanMgL: form.tanMgL ? Number(form.tanMgL) : undefined,
        doMgL: form.doMgL ? Number(form.doMgL) : undefined,
        flowHp: form.flowHp ? Number(form.flowHp) : undefined,
        deaths: Number(form.deaths) || 0,
        notes: form.notes || undefined,
      },
      photo ? { blob: photo.blob, fieldName: 'photoUrl' } : undefined,
    );
    if (photo && !res.queued) { URL.revokeObjectURL(photo.preview); setPhoto(null); }
    setMsg(res.queued ? `Queued offline (${pending + 1})`
      : res.error ? `Error: ${res.error}`
      : `Saved · recommended ${res.data?.recommendedKg ?? 0} kg today`);
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — entries queue locally'}</div>

      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Date</label><input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className="input" required /></div>
        <div>
          <label className="label">Meal</label>
          <select value={form.meal} onChange={e => setForm({ ...form, meal: e.target.value as 'AM' | 'PM' })} className="input">
            <option value="AM">AM (09:00)</option>
            <option value="PM">PM (17:30)</option>
          </select>
        </div>
      </div>

      {feeds.length > 0 ? (
        <div>
          <label className="label">Feed Used</label>
          <select value={form.feedProductId} onChange={e => setForm({ ...form, feedProductId: e.target.value })} className="input">
            <option value="">— None / Not tracking —</option>
            {feeds.map(f => (
              <option key={f.id} value={f.id} disabled={f.stockKg <= 0}>
                {f.brand} {f.name} · {f.pelletSizeMm}mm ({f.stockKg.toFixed(0)}kg left)
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 border border-amber-200">
          No feed products in inventory. Add them in Admin Settings to track stock deduction.
        </div>
      )}

      <div><label className="label">Feed actual (kg)</label><input type="number" step="0.01" value={form.feedActualKg} onChange={e => setForm({ ...form, feedActualKg: e.target.value })} className="input" required placeholder="2.50" /></div>

      <div className="grid grid-cols-3 gap-3">
        <div><label className="label">pH</label><input type="number" step="0.1" value={form.ph} onChange={e => setForm({ ...form, ph: e.target.value })} className="input" /></div>
        <div><label className="label">TAN (mg/L)</label><input type="number" step="0.01" value={form.tanMgL} onChange={e => setForm({ ...form, tanMgL: e.target.value })} className="input" /></div>
        <div><label className="label">DO (mg/L)</label><input type="number" step="0.1" value={form.doMgL} onChange={e => setForm({ ...form, doMgL: e.target.value })} className="input" /></div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Flow (hp)</label><input type="number" step="0.1" value={form.flowHp} onChange={e => setForm({ ...form, flowHp: e.target.value })} className="input" /></div>
        <div><label className="label">Deaths</label><input type="number" value={form.deaths} onChange={e => setForm({ ...form, deaths: e.target.value })} className="input" /></div>
      </div>

      <div><label className="label">Notes</label><textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className="input" rows={2} maxLength={500} /></div>

      <div>
        <label className="label">Photo (optional)</label>
        {photo ? (
          <div className="space-y-2">
            <img src={photo.preview} alt="preview" className="w-full max-h-48 object-cover rounded-lg border border-slate-200" />
            <button type="button" onClick={removePhoto} className="btn-sm">Remove photo</button>
          </div>
        ) : (
          <input type="file" accept="image/*" capture="environment" onChange={onPhoto} className="text-sm" disabled={compressing} />
        )}
        {compressing && <p className="text-xs text-slate-500 mt-1">Compressing…</p>}
        {photo && !online && <p className="text-xs text-amber-700 mt-1">Photo queued — will upload when online.</p>}
      </div>

      <button className="btn w-full" disabled={compressing}>{compressing ? 'Preparing…' : 'Submit log'}</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
EOF_LOGFORM

echo "▶ 4. Adding Notification Center & Sync Page"
cat > src/app/actions/notifications.ts << 'EOF_NOTIF'
'use server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';

export async function getNotifications() {
  const scope = await getSessionScope();
  if (!scope) return null;

  const [alerts, memos, pendingSales] = await Promise.all([
    prisma.alert.count({ where: { acknowledgedAt: null, batch: { pond: { site: { id: { in: scope.siteIds } } } } } }),
    prisma.memo.count({ where: { toUserId: scope.userId, readAt: null } }),
    scope.role !== 'FARM_HAND' 
      ? prisma.sale.count({ where: { status: 'PENDING_APPROVAL', batch: { pond: { site: { id: { in: scope.siteIds } } } } } })
      : 0
  ]);

  return { alerts, memos, pendingSales };
}
EOF_NOTIF

cat > src/app/components/NotificationBell.tsx << 'EOF_BELL'
'use client';
import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { getNotifications } from '@/app/actions/notifications';

export function NotificationBell() {
  const [data, setData] = useState<{ alerts: number, memos: number, pendingSales: number } | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getNotifications().then(setData);
    function handleClickOutside(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const total = (data?.alerts || 0) + (data?.memos || 0) + (data?.pendingSales || 0);

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} className="relative p-2 text-slate-500 hover:bg-slate-100 rounded-full transition-colors">
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" /></svg>
        {total > 0 && <span className="absolute top-1 right-1 w-2.5 h-2.5 bg-rose-500 rounded-full border-2 border-white"></span>}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-64 bg-white border border-slate-200 rounded-xl shadow-lg py-2 z-50 animate-slide-down">
          <div className="px-4 py-2 border-b border-slate-100 font-semibold text-sm">Notifications</div>
          
          {data?.alerts ? <Link href="/alerts" onClick={() => setOpen(false)} className="flex justify-between items-center px-4 py-2 hover:bg-slate-50 text-sm"><span>Alerts</span><span className="badge-warning">{data.alerts}</span></Link> : null}
          {data?.memos ? <Link href="/memos" onClick={() => setOpen(false)} className="flex justify-between items-center px-4 py-2 hover:bg-slate-50 text-sm"><span>Unread Memos</span><span className="badge-info">{data.memos}</span></Link> : null}
          {data?.pendingSales ? <Link href="/sales" onClick={() => setOpen(false)} className="flex justify-between items-center px-4 py-2 hover:bg-slate-50 text-sm"><span>Sales to Approve</span><span className="badge-danger">{data.pendingSales}</span></Link> : null}

          {total === 0 && <div className="px-4 py-6 text-center text-sm text-slate-500">You're all caught up!</div>}
        </div>
      )}
    </div>
  );
}
EOF_BELL

# Insert NotificationBell into Nav
sed -i 's/import { UserMenu } from '"'"'.\/UserMenu'"'"';/import { UserMenu } from '"'"'.\/UserMenu'"'"';\nimport { NotificationBell } from '"'"'.\/NotificationBell'"'"';/' src/app/components/Nav.tsx
sed -i 's/<OfflineBadge \/>/<NotificationBell \/>\n          <OfflineBadge \/>/' src/app/components/Nav.tsx

echo "▶ 5. Sync Page (Offline Queue)"
mkdir -p "src/app/(app)/sync"
cat > "src/app/(app)/sync/page.tsx" << 'EOF_SYNCPG'
import { SyncClient } from './SyncClient';

export default function SyncPage() {
  return (
    <div className="space-y-6 max-w-3xl mx-auto animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Sync Status</h1>
          <p className="page-subtitle">View and manage your offline queue</p>
        </div>
      </div>
      <SyncClient />
    </div>
  );
}
EOF_SYNCPG

cat > "src/app/(app)/sync/SyncClient.tsx" << 'EOF_SYNCCL'
'use client';
import { useState, useEffect } from 'react';
import { listPending, flush, remove } from '@/lib/offline/queue';

export function SyncClient() {
  const [items, setItems] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  async function load() { setItems(await listPending()); }
  useEffect(() => { load(); }, []);

  async function handleFlush() {
    setBusy(true); await flush(); await load(); setBusy(false);
  }

  async function handleDelete(id: string) {
    await remove(id); await load();
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <p className="text-sm text-slate-500">{items.length} pending items</p>
        <button onClick={handleFlush} disabled={busy || items.length === 0} className="btn">
          {busy ? 'Syncing…' : 'Force Sync Now'}
        </button>
      </div>

      {items.length === 0 ? (
        <div className="card p-8 text-center text-slate-500">All caught up! No pending items in the queue.</div>
      ) : (
        <div className="space-y-2">
          {items.map(i => (
            <div key={i.id} className="card p-4 flex justify-between items-center">
              <div>
                <div className="font-semibold text-sm text-slate-900">{i.endpoint}</div>
                <div className="text-xs text-slate-500">Attempts: {i.attempts} · Queued: {new Date(i.createdAt).toLocaleTimeString()}</div>
                {i.lastError && <div className="text-xs text-rose-600 mt-1">Error: {i.lastError}</div>}
              </div>
              <button onClick={() => handleDelete(i.id)} className="btn-sm text-rose-600 hover:bg-rose-50">Delete</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
EOF_SYNCCL

# Insert Sync link into UserMenu
sed -i 's/<Link href="\/memos" onClick={() => setOpen(false)} className="flex items-center gap-2 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 transition-colors">\n            <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9.5a2.5 2.5 0 00-2.5-2.5H15" \/><\/svg>\n            Memos\n          <\/Link>/<Link href="\/memos" onClick={() => setOpen(false)} className="flex items-center gap-2 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 transition-colors">\n            <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9.5a2.5 2.5 0 00-2.5-2.5H15" \/><\/svg>\n            Memos\n          <\/Link>\n          <Link href="\/sync" onClick={() => setOpen(false)} className="flex items-center gap-2 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 transition-colors">\n            <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" \/><\/svg>\n            Sync Status\n          <\/Link>/' src/app/components/UserMenu.tsx

echo ""
echo "▶ Running typecheck..."
if npm run typecheck; then
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✓ Batch A applied and typecheck passed!"
  echo "════════════════════════════════════════════════════════"
  echo ""
  echo "  Next steps:"
  echo "    1. git add -A"
  echo "    2. git commit -m 'feat(ops): feed inventory deduction, notification center, and sync status page'"
  echo "    3. git push -u origin feat/batch-a-operations"
  echo ""
else
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✗ typecheck FAILED"
  echo "════════════════════════════════════════════════════════"
  exit 1
fi