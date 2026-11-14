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
  git checkout -b feat/batch-b-commercial
  echo "  ✓ Created branch feat/batch-b-commercial"
elif [ "$CURRENT_BRANCH" != "feat/batch-b-commercial" ]; then
  echo "✗ Switch to main."
  exit 1
fi

echo "▶ Installing Dependencies (PDF Generation)"
npm install jspdf jspdf-autotable

echo "▶ 1. Updating Schema for Expenses"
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
  expenses       Expense[]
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
  expenses      Expense[]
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
  expenses       Expense[]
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

model Expense {
  id           String   @id @default(cuid())
  farmId       String
  farm         Farm     @relation(fields: [farmId], references: [id])
  siteId       String?
  site         Site?    @relation(fields: [siteId], references: [id])
  category     String
  amount       Float
  note         String?
  date         DateTime
  recordedById String
  recordedBy   User     @relation(fields: [recordedById], references: [id])
  createdAt    DateTime @default(now())
  @@index([farmId, date])
}

model FeedProduct {
  id         String @id @default(cuid())
  farmId     String
  farm       Farm   @relation(fields: [farmId], references: [id])
  name       String
  brand      String @default("Generic")
  proteinPct Float
  kgPerBag   Float
  costPerKg  Float
  stockKg    Float  @default(0)
  pelletSizeMm Float @default(0)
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

echo "  ▶ Generating migration for Expenses..."
npx prisma migrate dev --name expenses --skip-generate
npx prisma generate
echo "  ✓ Prisma Client regenerated"

echo "▶ 2. Adding Expense Actions and UI"
cat > src/app/actions/expenses.ts << 'EOF_EXP'
'use server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

export async function createExpense(input: unknown): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

  const schema = z.object({
    siteId: z.string().optional(),
    category: z.string().min(1).max(50),
    amount: z.number().positive(),
    note: z.string().max(500).optional(),
    date: z.string(),
  });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    const expense = await prisma.expense.create({
      data: {
        farmId: scope.farmId,
        siteId: p.data.siteId || null,
        category: p.data.category,
        amount: p.data.amount,
        note: p.data.note ?? null,
        date: new Date(p.data.date),
        recordedById: scope.userId,
      },
    });
    await audit('Expense', expense.id, 'create', scope.userId, null, expense);
    revalidatePath('/expenses');
    revalidatePath('/dashboard');
    return ok({ id: expense.id });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}
EOF_EXP

mkdir -p "src/app/(app)/expenses"
cat > "src/app/(app)/expenses/page.tsx" << 'EOF_EXPPG'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { ExpensesClient } from './ExpensesClient';

export const dynamic = 'force-dynamic';

export default async function ExpensesPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const expenses = await prisma.expense.findMany({
    where: { farmId: scope.farmId },
    include: { site: { select: { code: true } }, recordedBy: { select: { name: true } } },
    orderBy: { date: 'desc' },
    take: 100,
  });

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Operational Expenses</h1>
          <p className="page-subtitle">Track diesel, salaries, repairs, and other farm costs</p>
        </div>
      </div>
      <ExpensesClient initialExpenses={expenses} />
    </div>
  );
}
EOF_EXPPG

cat > "src/app/(app)/expenses/ExpensesClient.tsx" << 'EOF_EXPCL'
'use client';
import { useState } from 'react';
import { createExpense } from '@/app/actions/expenses';
import { useRouter } from 'next/navigation';

export function ExpensesClient({ initialExpenses }: { initialExpenses: any[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ category: 'Diesel', amount: '', note: '', date: new Date().toISOString().slice(0,10) });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const total = initialExpenses.reduce((a, e) => a + e.amount, 0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await createExpense({ ...form, amount: Number(form.amount) });
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { setForm({ ...form, amount: '', note: '' }); router.refresh(); }
  }

  return (
    <div className="space-y-6">
      <div className="stat-card">
        <div className="stat-label">Total Expenses (All Time)</div>
        <div className="stat-value text-rose-700">₦{total.toLocaleString()}</div>
      </div>

      <form onSubmit={handleSubmit} className="card p-5 space-y-3">
        <h2 className="font-semibold text-slate-900">Log New Expense</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <select value={form.category} onChange={e => setForm({...form, category: e.target.value})} className="input">
            <option>Diesel / Fuel</option>
            <option>Electricity</option>
            <option>Salaries</option>
            <option>Pond Repairs</option>
            <option>Transport</option>
            <option>Other</option>
          </select>
          <input required type="number" placeholder="Amount (₦)" value={form.amount} onChange={e => setForm({...form, amount: e.target.value})} className="input" />
          <input required type="date" value={form.date} onChange={e => setForm({...form, date: e.target.value})} className="input" />
          <input placeholder="Note (optional)" value={form.note} onChange={e => setForm({...form, note: e.target.value})} className="input" />
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add Expense'}</button>
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>

      <div className="card overflow-hidden p-0">
        <table className="data-table">
          <thead><tr><th>Date</th><th>Category</th><th>Note</th><th>Logged By</th><th className="text-right">Amount</th></tr></thead>
          <tbody>
            {initialExpenses.map(e => (
              <tr key={e.id}>
                <td>{new Date(e.date).toLocaleDateString('en-GB')}</td>
                <td className="font-medium">{e.category}</td>
                <td className="text-slate-500">{e.note || '—'}</td>
                <td>{e.recordedBy.name}</td>
                <td className="text-right font-bold text-rose-700">₦{e.amount.toLocaleString()}</td>
              </tr>
            ))}
            {initialExpenses.length === 0 && <tr><td colSpan={5} className="text-center py-4 text-slate-500">No expenses logged.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
EOF_EXPCL

echo "▶ 3. PDF Invoice Generator"
cat > "src/app/(app)/sales/[id]/InvoiceButton.tsx" << 'EOF_INVBTN'
'use client';
import { useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

export function InvoiceButton({ sale, farm }: { sale: any, farm: any }) {
  const [busy, setBusy] = useState(false);

  function generatePDF() {
    setBusy(true);
    const doc = new jsPDF();

    // Header
    doc.setFontSize(22);
    doc.setTextColor(13, 148, 136); // Teal
    doc.text(farm.name || 'Gusto Farm', 14, 22);
    
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(farm.location || 'Lagos, Nigeria', 14, 28);
    
    // Invoice Details
    doc.setFontSize(16);
    doc.setTextColor(0);
    doc.text('INVOICE', 14, 45);
    
    doc.setFontSize(10);
    doc.text(`Invoice No: ${sale.invoiceNo}`, 14, 52);
    doc.text(`Date: ${new Date(sale.date).toLocaleDateString('en-GB')}`, 14, 58);
    doc.text(`Due Date: ${new Date(sale.dueDate).toLocaleDateString('en-GB')}`, 14, 64);

    // Buyer Details
    doc.text('Billed To:', 14, 78);
    doc.setFont('helvetica', 'bold');
    doc.text(sale.buyer.name, 14, 84);
    doc.setFont('helvetica', 'normal');
    if (sale.buyer.phone) doc.text(sale.buyer.phone, 14, 90);

    // Table
    const tableData = sale.lines.map((l: any) => [
      l.gradeCode,
      `${l.weightKg} kg`,
      `NGN ${l.unitPrice.toLocaleString()}`,
      `NGN ${l.lineTotal.toLocaleString()}`
    ]);

    autoTable(doc, {
      startY: 100,
      head: [['Grade', 'Weight', 'Unit Price', 'Total']],
      body: tableData,
      theme: 'striped',
      headStyles: { fillColor: [13, 148, 136] },
      styles: { fontSize: 10 },
    });

    // Totals
    const finalY = (doc as any).lastAutoTable.finalY + 10;
    doc.setFont('helvetica', 'bold');
    doc.text(`Total Amount: NGN ${sale.totalAmount.toLocaleString()}`, 14, finalY);
    doc.setFont('helvetica', 'normal');
    doc.text(`Amount Paid: NGN ${sale.paidAmount.toLocaleString()}`, 14, finalY + 6);
    
    doc.setFontSize(12);
    doc.setTextColor(200, 0, 0);
    doc.text(`Balance Due: NGN ${(sale.totalAmount - sale.paidAmount).toLocaleString()}`, 14, finalY + 14);

    doc.save(`${sale.invoiceNo}.pdf`);
    setBusy(false);
  }

  return (
    <button onClick={generatePDF} disabled={busy} className="btn-secondary text-sm">
      {busy ? 'Generating…' : 'Download PDF'}
    </button>
  );
}
EOF_INVBTN

# Update Sales Detail Page to include the button
cat > "src/app/(app)/sales/[id]/page.tsx" << 'EOF_SALEDET'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import { PaymentForm } from '@/app/components/forms/PaymentForm';
import { getActiveNotices } from '@/lib/notices';
import { SaleApprovalActions } from './SaleApprovalActions';
import { InvoiceButton } from './InvoiceButton';

export default async function SaleDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const s = await prisma.sale.findUnique({
    where: { id },
    include: { buyer: true, lines: true, payments: true, batch: { include: { pond: true } } },
  });
  if (!s || !scope.siteIds.includes(s.batch.pond.siteId)) notFound();

  const farm = await prisma.farm.findUnique({ where: { id: scope.farmId } });

  const outstanding = s.totalAmount - s.paidAmount;
  const footers = await getActiveNotices({ farmId: scope.farmId, type: 'INVOICE_FOOTER', roles: ['BUYER', 'OWNER', 'MANAGER'] as any }).catch(() => []);

  return (
    <div className="space-y-6 max-w-2xl animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">{s.invoiceNo}</h1>
          <p className="page-subtitle">{s.buyer.name} · {new Date(s.date).toLocaleDateString('en-GB')}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className={`badge ${
            s.status === 'PAID' ? 'badge-success' : 
            s.status === 'OVERDUE' || s.status === 'REJECTED' ? 'badge-danger' : 
            s.status === 'PENDING_APPROVAL' ? 'badge-info' : 'badge-warning'
          }`}>{s.status.toLowerCase().replace('_', ' ')}</span>
          <InvoiceButton sale={s} farm={farm} />
        </div>
      </div>

      {s.status === 'PENDING_APPROVAL' && scope.role !== 'FARM_HAND' && <SaleApprovalActions saleId={s.id} />}

      {s.status === 'REJECTED' && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 p-4 text-sm text-rose-800">
          <strong>Rejected by Manager:</strong> {s.rejectionReason}
        </div>
      )}

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Invoice summary</h2>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-slate-500 text-xs">Pond</dt><dd className="text-slate-900">{s.batch.pond.code}</dd></div>
          <div><dt className="text-slate-500 text-xs">Total</dt><dd className="text-slate-900 font-semibold">₦{s.totalAmount.toLocaleString()}</dd></div>
          <div><dt className="text-slate-500 text-xs">Paid</dt><dd className="text-slate-900">₦{s.paidAmount.toLocaleString()}</dd></div>
          <div><dt className="text-slate-500 text-xs">Outstanding</dt><dd className={outstanding > 0.01 ? 'text-rose-700 font-semibold' : 'text-emerald-700 font-semibold'}>₦{outstanding.toLocaleString()}</dd></div>
        </dl>
      </section>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Line items</h2>
        <table className="data-table">
          <thead><tr><th>Grade</th><th className="text-right">Weight</th><th className="text-right">₦/kg</th><th className="text-right">Total</th></tr></thead>
          <tbody>
            {s.lines.map(l => (
              <tr key={l.id}><td>{l.gradeCode}</td><td className="text-right">{l.weightKg} kg</td><td className="text-right">₦{l.unitPrice.toLocaleString()}</td><td className="text-right font-medium">₦{l.lineTotal.toLocaleString()}</td></tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Payments</h2>
        {s.payments.length === 0 ? <p className="text-sm text-slate-500">None yet.</p> : (
          <table className="data-table">
            <thead><tr><th>Date</th><th>Method</th><th>Reference</th><th className="text-right">Amount</th></tr></thead>
            <tbody>
              {s.payments.map(p => (
                <tr key={p.id}><td>{new Date(p.date).toLocaleDateString('en-GB')}</td><td>{p.method}</td><td>{p.reference ?? '—'}</td><td className="text-right font-medium">₦{p.amount.toLocaleString()}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {s.status !== 'PENDING_APPROVAL' && s.status !== 'REJECTED' && outstanding > 0.01 && (
        <section><h2 className="font-semibold text-slate-900 mb-3">Record payment</h2><PaymentForm saleId={s.id} outstanding={outstanding} /></section>
      )}

      {footers.length > 0 && (
        <section className="card p-5 text-xs text-slate-600">
          {footers.map(f => <p key={f.id} className="whitespace-pre-wrap">{f.body}</p>)}
        </section>
      )}
    </div>
  );
}
EOF_SALEDET

echo "▶ 4. Role-Based Dashboards"
# Update Nav to include Expenses
sed -i 's/{isManager && <NavLink href="\/inputs">Inputs<\/NavLink>}/{isManager \&\& <NavLink href="\/inputs">Inputs<\/NavLink>}\n          {isManager \&\& <NavLink href="\/expenses">Expenses<\/NavLink>}/' src/app/components/Nav.tsx

# Update Dashboard
cat > "src/app/(app)/dashboard/page.tsx" << 'EOF_DASH'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { sgr, fcr, biomassKg } from '@/lib/automation/metrics';
import { recommendedFeedKg, plannedFeedForDay } from '@/lib/automation/feed';
import { daysBetween } from '@/lib/utils/date';
import { getActiveNotices } from '@/lib/notices';
import { NoticeBanner } from '@/app/components/NoticeBanner';
import { Card } from '@/app/components/Card';
import { AlertsList } from '@/app/components/AlertsList';
import Link from 'next/link';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function Dashboard() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const batches = await prisma.batch.findMany({
    where: { status: { in: ['ACTIVE', 'HARVESTING'] }, pond: { site: { id: { in: scope.siteIds } } } },
    include: {
      pond: { include: { site: true } },
      checks: { orderBy: { dayNumber: 'desc' }, take: 2 },
      logs: { select: { deaths: true, feedActualKg: true } },
      alerts: { where: { acknowledgedAt: null }, orderBy: { createdAt: 'desc' }, take: 5 },
    },
    orderBy: { createdAt: 'asc' },
  });

  const notices = await getActiveNotices({ farmId: scope.farmId, type: 'DASHBOARD_BANNER', roles: [scope.role as any] }).catch(() => []);

  // ROLE SPECIFIC DATA
  let financials = null;
  let myTasks: any[] = [];

  if (scope.role === 'OWNER' || scope.role === 'MANAGER') {
    const [revenue, expenses, inputCosts] = await Promise.all([
      prisma.sale.aggregate({ where: { batch: { pond: { site: { farmId: scope.farmId } } }, status: { not: 'PENDING_APPROVAL' } }, _sum: { totalAmount: true, paidAmount: true } }),
      prisma.expense.aggregate({ where: { farmId: scope.farmId }, _sum: { amount: true } }),
      prisma.inputReceipt.aggregate({ where: { site: { farmId: scope.farmId } }, _sum: { totalAmount: true } })
    ]);
    financials = {
      totalRevenue: revenue._sum.totalAmount ?? 0,
      collected: revenue._sum.paidAmount ?? 0,
      expenses: expenses._sum.amount ?? 0,
      inputs: inputCosts._sum.totalAmount ?? 0,
    };
  } else if (scope.role === 'FARM_HAND') {
    myTasks = await prisma.task.findMany({
      where: { assignedToId: scope.userId, status: { in: ['PENDING', 'OVERDUE'] } },
      orderBy: { dueAt: 'asc' },
      take: 5
    });
  }

  if (batches.length === 0 && !financials && myTasks.length === 0) {
    return (
      <div className="space-y-6 animate-fade-in">
        <NoticeBanner notices={notices} />
        <div className="card p-12 text-center flex flex-col items-center justify-center">
          <h3 className="text-lg font-semibold text-slate-900">No active batches</h3>
          {scope.role !== 'FARM_HAND' && <Link href="/batches/new" className="btn mt-5">Create Batch</Link>}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in max-w-7xl mx-auto">
      <NoticeBanner notices={notices} />

      <div className="page-header">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Good day, {scope.role === 'OWNER' ? 'Boss' : scope.role === 'MANAGER' ? 'Manager' : 'Team'}.</h1>
          <p className="text-sm text-slate-500 mt-1">Here is your overview for today.</p>
        </div>
      </div>

      {financials && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <Card label="Total Revenue" value={`₦${financials.totalRevenue.toLocaleString()}`} sub={`₦${financials.collected.toLocaleString()} collected`} />
          <Card label="Total Expenses" value={`₦${financials.expenses.toLocaleString()}`} sub="Farm-wide operational" />
          <Card label="Input Costs" value={`₦${financials.inputs.toLocaleString()}`} sub="Feed, fingerlings, etc." />
          <Card label="Net Cash" value={`₦${(financials.collected - financials.expenses - financials.inputs).toLocaleString()}`} sub="Collected - Expenses - Inputs" />
        </div>
      )}

      {scope.role === 'FARM_HAND' && myTasks.length > 0 && (
        <div className="card p-5 mb-6">
          <h2 className="font-semibold text-slate-900 mb-3">Your Pending Tasks</h2>
          <ul className="space-y-2">
            {myTasks.map(t => (
              <li key={t.id} className="flex justify-between items-center bg-slate-50 p-3 rounded-lg border border-slate-100">
                <div>
                  <div className="font-medium text-sm text-slate-900">{t.title}</div>
                  <div className="text-xs text-slate-500">Due {new Date(t.dueAt).toLocaleDateString('en-GB')}</div>
                </div>
                <Link href={`/tasks/${t.id}`} className="btn-sm">View</Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {batches.map(batch => {
          const day = daysBetween(batch.stockingDate, new Date()) + 1;
          const totalDeaths = batch.logs.reduce((a, l) => a + l.deaths, 0);
          const totalFeed = batch.logs.reduce((a, l) => a + (l.feedActualKg ?? 0), 0);
          const survivors = Math.max(batch.fingerlingsStocked - batch.fishTransferredOut - totalDeaths, 0);
          const latest = batch.checks[0];
          const prev = batch.checks[1];
          const mean = latest?.meanWeightG ?? batch.avgStartWeightG;
          const bKg = biomassKg(survivors, mean);
          const intervalSgr = latest && prev ? sgr(prev.meanWeightG, latest.meanWeightG, latest.dayNumber - prev.dayNumber) : 0;
          const gainKg = bKg - (batch.fingerlingsStocked * batch.avgStartWeightG) / 1000;
          const cumFcr = gainKg > 0 ? fcr(totalFeed, gainKg) : 0;
          const plan = plannedFeedForDay(day);
          const rec = recommendedFeedKg({ survivors, meanWeightG: mean, day });
          const openAlerts = batch.alerts.length;

          return (
            <section key={batch.id} className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 space-y-5 transition-all duration-200 hover:shadow-md">
              <div className="flex items-center justify-between gap-4 flex-wrap border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 tracking-tight">{batch.pond.site.code} · Pond {batch.pond.code} · Day {day}</h2>
                  <p className="text-xs text-slate-500 mt-1">Stocked {new Date(batch.stockingDate).toLocaleDateString('en-GB')} · {batch.fingerlingsStocked} fish</p>
                </div>
                <div className="flex gap-2 flex-wrap">
                  <Link href={`/batches/${batch.id}/log`} className="btn-sm">Log Feed</Link>
                  <Link href={`/batches/${batch.id}/growth`} className="btn-sm">Weigh</Link>
                  <Link href={`/batches/${batch.id}`} className="btn-sm bg-slate-900 text-white hover:bg-slate-800">Details</Link>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Card label="Survivors" value={survivors.toString()} sub={`${((survivors / Math.max(batch.fingerlingsStocked, 1)) * 100).toFixed(1)}% survival`} />
                <Card label="Mean weight" value={`${mean.toFixed(0)} g`} sub={intervalSgr ? `SGR ${intervalSgr.toFixed(2)}%/day` : 'No check yet'} />
                <Card label="Biomass" value={`${bKg.toFixed(1)} kg`} />
                <Card label="FCR" value={cumFcr ? cumFcr.toFixed(2) : '—'} sub="Target 1.20" />
              </div>

              <div className="flex items-center justify-between gap-4 text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-100 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="badge-info">{plan.pelletMm} mm</span>
                  <span>AM {plan.amKg}kg / PM {plan.pmKg}kg</span>
                </div>
                <div>Recommended: <strong className="text-teal-700">{rec.kg} kg</strong></div>
                {openAlerts > 0 && <Link href="/alerts" className="badge-warning animate-pulse">{openAlerts} alerts</Link>}
              </div>

              {openAlerts > 0 && (
                <div className="pt-2">
                  <AlertsList alerts={batch.alerts} allowAcknowledge />
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
EOF_DASH

echo ""
echo "▶ Running typecheck..."
if npm run typecheck; then
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✓ Phase B applied and typecheck passed!"
  echo "════════════════════════════════════════════════════════"
  echo "  1. git add -A"
  echo "  2. git commit -m 'feat(commercial): expenses, pdf invoices, role dashboards'"
  echo "  3. git push -u origin feat/batch-b-commercial"
  echo ""
else
  echo "✗ typecheck FAILED"
  exit 1
fi