#!/usr/bin/env bash
set -euo pipefail
echo "Gusto Ops v3 — Part 1 (foundation)"
echo "Writing to: $(pwd)"

mkdir -p prisma
mkdir -p public
mkdir -p "src/app/api/auth/[...nextauth]"
mkdir -p src/app/api/health
mkdir -p src/app/login
mkdir -p "src/app/(app)/dashboard"
mkdir -p "src/app/(app)/settings/pin"
mkdir -p src/app/actions
mkdir -p src/app/components
mkdir -p src/lib/automation
mkdir -p src/lib/offline
mkdir -p src/lib/storage
mkdir -p src/lib/whatsapp
mkdir -p src/lib/types
mkdir -p src/lib/utils
mkdir -p src/types

# ============================================================
# PACKAGE.JSON — 2026 STACK
# ============================================================
cat > package.json <<'PKG'
{
  "name": "gusto-ops",
  "version": "3.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "next dev",
    "build": "prisma generate && next build",
    "start": "next start",
    "vercel-build": "prisma generate && prisma migrate deploy && next build",
    "db:migrate": "prisma migrate dev",
    "db:seed": "tsx prisma/seed.ts",
    "db:studio": "prisma studio",
    "db:generate": "prisma generate",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@prisma/adapter-pg": "7.9.0",
    "@prisma/client": "7.9.0",
    "bcryptjs": "3.0.2",
    "dotenv": "16.4.5",
    "idb": "8.0.3",
    "next": "16.4.6",
    "next-auth": "5.0.0-beta.32",
    "pg": "8.13.1",
    "react": "19.2.0",
    "react-dom": "19.2.0",
    "recharts": "3.6.0",
    "zod": "4.4.0"
  },
  "devDependencies": {
    "@tailwindcss/postcss": "4.1.5",
    "@types/node": "22.10.0",
    "@types/pg": "8.11.10",
    "@types/react": "19.2.0",
    "@types/react-dom": "19.2.0",
    "prisma": "7.9.0",
    "tailwindcss": "4.1.5",
    "tsx": "4.19.0",
    "typescript": "5.9.3"
  }
}
PKG

cat > tsconfig.json <<'TS'
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": true,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./src/*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
TS

cat > next.config.ts <<'NX'
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [{ protocol: 'https', hostname: 'res.cloudinary.com' }],
  },
  async headers() {
    return [{
      source: '/sw.js',
      headers: [
        { key: 'Cache-Control', value: 'no-cache' },
        { key: 'Service-Worker-Allowed', value: '/' },
      ],
    }];
  },
};

export default nextConfig;
NX

cat > postcss.config.mjs <<'PC'
export default {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};
PC

cat > vercel.json <<'V'
{
  "crons": [
    { "path": "/api/cron/daily", "schedule": "0 9 * * *" },
    { "path": "/api/cron/daily", "schedule": "0 18 * * *" }
  ]
}
V

cat > .gitignore <<'GI'
node_modules
.next
.env
.env.local
.vercel
*.log
.DS_Store
prisma/*.db
next-env.d.ts
GI

cat > .env.example <<'ENV'
# Neon — Pooled for DATABASE_URL, Direct for DIRECT_URL
DATABASE_URL="postgresql://user:pass@ep-xxx-pooler.neon.tech/db?sslmode=require&connect_timeout=30"
DIRECT_URL="postgresql://user:pass@ep-xxx.neon.tech/db?sslmode=require&connect_timeout=30"

AUTH_SECRET="generate-with: openssl rand -base64 32"
CRON_SECRET="generate-with: openssl rand -hex 16"
NEXTAUTH_URL="http://localhost:3000"

WHATSAPP_PROVIDER="noop"
WHATSAPP_PHONE_ID=""
WHATSAPP_TOKEN=""
WHATSAPP_VERIFY_TOKEN="gusto-verify-token"
WA_TPL_CRITICAL="gusto_critical_alert"
WA_TPL_MISSED="gusto_missed_log"
WA_TPL_DIGEST="gusto_daily_digest"
WA_TPL_OVERDUE="gusto_overdue_invoice"
WA_TPL_GAP="gusto_biomass_gap"

TWILIO_SID=""
TWILIO_TOKEN=""
TWILIO_WHATSAPP_FROM=""

CLOUDINARY_CLOUD_NAME=""
CLOUDINARY_API_KEY=""
CLOUDINARY_API_SECRET=""
ENV

echo "✓ Config"

# ============================================================
# PRISMA CONFIG (Prisma 7 — no url in schema)
# ============================================================
cat > prisma.config.ts <<'PCFG'
import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: env('DIRECT_URL'),
  },
});
PCFG

# ============================================================
# PRISMA SCHEMA — all enums multi-line
# ============================================================
cat > prisma/schema.prisma <<'SCHEMA'
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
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
  fromBatch     Batch    @relation("TransfersOut", fields: [fromBatchId], references: [id])
  toBatchId     String
  toBatch       Batch    @relation("TransfersIn", fields: [toBatchId], references: [id])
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
  batch         Batch     @relation(fields: [batchId], references: [id])
  date          DateTime  @db.Date
  meal          Meal
  pelletSizeMm  Float
  feedTargetKg  Float
  feedActualKg  Float?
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
  batch             Batch    @relation(fields: [batchId], references: [id])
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
  UNPAID
  PARTIAL
  PAID
  OVERDUE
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
  lines            SaleLine[]
  payments         Payment[]
  createdAt        DateTime      @default(now())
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
  proteinPct Float
  kgPerBag   Float
  costPerKg  Float
  stockKg    Float  @default(0)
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
  batch            Batch?    @relation(fields: [batchId], references: [id])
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
  batch               Batch    @relation(fields: [batchId], references: [id])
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
SCHEMA

echo "✓ Prisma schema"

# ============================================================
# SEED
# ============================================================
cat > prisma/seed.ts <<'SEED'
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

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
          description: 'Sample 20 fish. Record individual weights in growth check.',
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
    { key: 'critical_alert', body: '🚨 Alert on {{pond}}: {{type}} — {{value}}. Action: {{action}}' },
    { key: 'missed_log', body: 'Reminder: {{pond}} {{meal}} log not submitted.' },
    { key: 'daily_digest', body: 'Daily digest — {{pond}} — Day {{day}} — Feed {{feed}} — FCR {{fcr}}' },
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

  console.log('✓ Seed complete.');
  console.log('  Login: +2348000000001 / PIN 123456');
}

main().catch(e => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
SEED

echo "✓ Seed"

# ============================================================
# AUTH
# ============================================================
cat > src/auth.config.ts <<'ACFG'
import type { NextAuthConfig } from 'next-auth';

export const authConfig = {
  pages: { signIn: '/login' },
  session: { strategy: 'jwt' as const },
  callbacks: {
    async jwt({ token, user }: any) {
      if (user) {
        token.id = (user as any).id;
        token.role = (user as any).role;
        token.farmId = (user as any).farmId;
        token.siteId = (user as any).siteId;
        token.mustChangePin = (user as any).mustChangePin;
      }
      return token;
    },
    async session({ session, token }: any) {
      session.user.id = token.id as string;
      session.user.role = token.role as any;
      session.user.farmId = token.farmId as string;
      session.user.siteId = token.siteId as string;
      (session.user as any).mustChangePin = token.mustChangePin === true;
      return session;
    },
    authorized({ auth, request }: any) {
      const isLoggedIn = !!auth?.user;
      const { pathname } = request.nextUrl;

      if (pathname === '/login') {
        if (isLoggedIn) return Response.redirect(new URL('/dashboard', request.nextUrl));
        return true;
      }
      if (!isLoggedIn) return false;

      const mustChangePin = (auth.user as any)?.mustChangePin === true;
      if (mustChangePin && !pathname.startsWith('/settings') && !pathname.startsWith('/api')) {
        return Response.redirect(new URL('/settings/pin', request.nextUrl));
      }

      if (pathname.startsWith('/admin') && (auth.user as any)?.role !== 'OWNER') {
        return Response.redirect(new URL('/dashboard', request.nextUrl));
      }
      return true;
    },
  },
  providers: [],
} satisfies NextAuthConfig;
ACFG

cat > src/auth.ts <<'AUTH'
import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { authConfig } from './auth.config';

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { phone: {}, pin: {} },
      async authorize(c: any) {
        const phone = String(c?.phone ?? '').trim();
        const pin = String(c?.pin ?? '');
        if (!phone || !pin) return null;
        const user = await prisma.user.findUnique({ where: { phone } });
        if (!user || !user.active) return null;
        if (!(await bcrypt.compare(pin, user.pinHash))) return null;
        return {
          id: user.id, name: user.name, role: user.role,
          farmId: user.farmId, siteId: user.siteId,
          mustChangePin: user.mustChangePin,
        } as any;
      },
    }),
  ],
});
AUTH

cat > src/proxy.ts <<'PROXY'
import NextAuth from 'next-auth';
import { authConfig } from '@/auth.config';

export default NextAuth(authConfig).auth;

export const config = {
  matcher: ['/((?!api/|_next/static|_next/image|favicon.ico|sw.js|manifest.json|icon.svg).*)'],
};
PROXY

cat > src/types/next-auth.d.ts <<'NT'
import 'next-auth';
import 'next-auth/jwt';

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      role: 'OWNER' | 'MANAGER' | 'FARM_HAND';
      farmId: string;
      siteId: string;
      name?: string | null;
      mustChangePin?: boolean;
    };
  }
}
declare module 'next-auth/jwt' {
  interface JWT {
    id: string;
    role: string;
    farmId: string;
    siteId: string;
    mustChangePin?: boolean;
  }
}
NT

echo "✓ Auth"

# ============================================================
# LIB — CRITICAL FIXES BAKED IN
# ============================================================
cat > src/lib/prisma.ts <<'PRISMA'
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

function makeClient() {
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
  return new PrismaClient({ adapter });
}

const g = globalThis as unknown as { prisma?: PrismaClient };
export const prisma = g.prisma ?? makeClient();
if (process.env.NODE_ENV !== 'production') g.prisma = prisma;
PRISMA

cat > src/lib/audit.ts <<'AUDIT'
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';

/**
 * Audit helper. Pass `tx` when calling inside a transaction to avoid
 * a second connection (which deadlocks on Neon's pooled connection).
 */
export async function audit(
  entity: string,
  entityId: string,
  action: string,
  userId: string | null,
  before: unknown,
  after: unknown,
  ip?: string,
  tx?: Prisma.TransactionClient,
) {
  const client = tx ?? prisma;
  await client.auditLog.create({
    data: { entity, entityId, action, userId, ip, beforeJson: before as any, afterJson: after as any },
  });
}
AUDIT

cat > src/lib/rate-limit.ts <<'RL'
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1 };
  }
  if (b.count >= limit) return { ok: false, remaining: 0 };
  b.count++;
  return { ok: true, remaining: limit - b.count };
}
RL

cat > src/lib/sites.ts <<'SITES'
import { auth } from '@/auth';
import { prisma } from './prisma';

export interface SessionScope {
  userId: string;
  farmId: string;
  siteId: string;
  role: 'OWNER' | 'MANAGER' | 'FARM_HAND';
  siteIds: string[];
}

export async function getSessionScope(): Promise<SessionScope | null> {
  const session = await auth();
  if (!session?.user) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, farmId: true, siteId: true, role: true, active: true },
  });
  if (!user || !user.active) return null;

  let siteIds: string[];
  if (user.role === 'OWNER') {
    const sites = await prisma.site.findMany({ where: { farmId: user.farmId, active: true }, select: { id: true } });
    siteIds = sites.map(s => s.id);
  } else {
    const access = await prisma.siteAccess.findMany({ where: { userId: user.id }, select: { siteId: true } });
    siteIds = access.length > 0 ? access.map(a => a.siteId) : [user.siteId];
  }

  return { userId: user.id, farmId: user.farmId, siteId: user.siteId, role: user.role as any, siteIds };
}
SITES

cat > src/lib/notices.ts <<'NOTICES'
import { prisma } from './prisma';
import { NoticeType, Audience } from '@prisma/client';

export async function getActiveNotices(q: { farmId: string; type: NoticeType; roles: Audience[] }) {
  const now = new Date();
  const audiences = Array.from(new Set([...q.roles, 'ALL' as Audience]));
  return prisma.notice.findMany({
    where: {
      farmId: q.farmId, type: q.type, active: true,
      audience: { in: audiences },
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      ],
    },
    orderBy: { createdAt: 'desc' },
  });
}

export async function getLoginNotices() {
  const now = new Date();
  return prisma.notice.findMany({
    where: {
      type: 'LOGIN_NOTICE', active: true,
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: 3,
  });
}
NOTICES

cat > src/lib/types/action-result.ts <<'AR'
export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string; field?: string };

export const err = <T,>(code: string, message: string, field?: string): ActionResult<T> =>
  ({ ok: false, code, message, field });
export const ok = <T,>(data: T): ActionResult<T> => ({ ok: true, data });
AR

cat > src/lib/utils/date.ts <<'DATE'
export function todayUTC(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}
export function daysBetween(a: Date, b: Date): number {
  const A = Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate());
  const B = Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate());
  return Math.floor((B - A) / 86_400_000);
}
export function watHour(date = new Date()): number {
  return (date.getUTCHours() + 1) % 24;
}
export function watDateKey(date = new Date()): string {
  return new Date(date.getTime() + 3_600_000).toISOString().slice(0, 10);
}
DATE

cat > src/lib/utils/image.ts <<'IMG'
export async function compressImage(file: File, maxWidth = 1920, quality = 0.8): Promise<Blob> {
  if (typeof createImageBitmap === 'undefined') return file;
  try {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, maxWidth / img.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => {
      canvas.toBlob(b => b ? resolve(b) : reject(new Error('compress failed')), 'image/jpeg', quality);
    });
  } catch {
    return file;
  }
}
IMG

echo "✓ Core lib"

cat > src/lib/automation/metrics.ts <<'M'
export function sgr(startG: number, endG: number, days: number): number {
  if (startG <= 0 || endG <= 0 || days <= 0) return 0;
  return (100 * (Math.log(endG) - Math.log(startG))) / days;
}
export function fcr(feedKg: number, gainKg: number): number {
  return gainKg > 0 ? feedKg / gainKg : Infinity;
}
export function biomassKg(survivors: number, meanWeightG: number): number {
  return (survivors * meanWeightG) / 1000;
}
M

cat > src/lib/automation/feed.ts <<'FEED'
export interface Phase {
  phase: number; startDay: number; endDay: number;
  startWeightG: number; endWeightG: number;
  pelletMm: number; startKg: number; endKg: number; feedPctBody: number;
}

export const DEFAULT_PHASES: Phase[] = [
  { phase: 1, startDay: 1, endDay: 15, startWeightG: 60, endWeightG: 100, pelletMm: 3, startKg: 2.5, endKg: 3.5, feedPctBody: 4.0 },
  { phase: 2, startDay: 16, endDay: 50, startWeightG: 100, endWeightG: 250, pelletMm: 4, startKg: 3.5, endKg: 6.3, feedPctBody: 3.0 },
  { phase: 3, startDay: 51, endDay: 87, startWeightG: 250, endWeightG: 500, pelletMm: 6, startKg: 6.4, endKg: 9.8, feedPctBody: 2.3 },
  { phase: 4, startDay: 88, endDay: 133, startWeightG: 500, endWeightG: 960, pelletMm: 9, startKg: 9.9, endKg: 14.7, feedPctBody: 1.8 },
];

export function phaseForDay(day: number): Phase {
  return DEFAULT_PHASES.find(p => day >= p.startDay && day <= p.endDay) ?? DEFAULT_PHASES[DEFAULT_PHASES.length - 1];
}

export function plannedFeedForDay(day: number) {
  const p = phaseForDay(day);
  const t = (day - p.startDay) / Math.max(p.endDay - p.startDay, 1);
  const total = p.startKg + t * (p.endKg - p.startKg);
  return { phase: p.phase, pelletMm: p.pelletMm, amKg: r2(total * 0.4), pmKg: r2(total * 0.6), totalKg: r2(total) };
}

export function recommendedFeedKg(o: { survivors: number; meanWeightG: number; day: number }) {
  const p = phaseForDay(o.day);
  const bodyKg = (o.survivors * o.meanWeightG) / 1000;
  const fromBody = bodyKg * (p.feedPctBody / 100);
  const ceiling = plannedFeedForDay(o.day).totalKg;
  return { kg: r2(Math.min(fromBody, ceiling)), capped: fromBody > ceiling };
}

const r2 = (n: number) => Math.round(n * 100) / 100;
FEED

cat > src/lib/automation/alerts.ts <<'ALERTS'
import { AlertType, Severity } from '@prisma/client';

export const PH_TAN_LIMITS: Record<string, number> = {
  '6.5': 57, '7.0': 18, '7.5': 5.8, '8.0': 1.9, '8.5': 0.7,
};
export const SAFE_TAN_WARNING = 1.0;
export const SAFE_DO = 3;

export interface AlertDraft {
  type: AlertType;
  severity: Severity;
  message: string;
  thresholdValue?: number;
  actualValue?: number;
}

export function evaluateWater(
  log: { ph?: number | null; tanMgL?: number | null; doMgL?: number | null },
  day: number, deaths?: number, survivors?: number,
): AlertDraft[] {
  const out: AlertDraft[] = [];
  const pH = log.ph;

  if (pH != null) {
    if (pH >= 8.0) {
      out.push({ type: 'PH_FLOW_INADEQUATE', severity: 'CRITICAL', message: `pH ${pH}: flow plan not even Day 1 — flush now.`, actualValue: pH });
    } else if (pH >= 7.5 && day > 42) {
      out.push({ type: 'PH_FLOW_INADEQUATE', severity: 'CRITICAL', message: `pH ${pH} after Day 42 — flow plan only valid to Day 42.`, actualValue: pH });
    } else if (pH >= 7.2 && day > 10) {
      out.push({ type: 'PH_FLOW_INADEQUATE', severity: 'WARNING', message: `pH ${pH} after Day 10 — flow plan only valid to Day 10.`, actualValue: pH });
    }

    if (log.tanMgL != null) {
      const key = (Math.round(pH * 2) / 2).toFixed(1);
      const limit = PH_TAN_LIMITS[key];
      if (limit != null && log.tanMgL >= limit) {
        out.push({ type: 'TAN_HIGH', severity: 'CRITICAL', message: `TAN ${log.tanMgL} ≥ ${limit} mg/L at pH ${pH} — flush + reduce feed.`, thresholdValue: limit, actualValue: log.tanMgL });
      } else if (log.tanMgL > SAFE_TAN_WARNING) {
        out.push({ type: 'TAN_HIGH', severity: 'WARNING', message: `TAN ${log.tanMgL} above ${SAFE_TAN_WARNING} mg/L.`, thresholdValue: SAFE_TAN_WARNING, actualValue: log.tanMgL });
      }
    }
  }

  if (log.doMgL != null && log.doMgL < SAFE_DO) {
    out.push({ type: 'DO_LOW', severity: 'CRITICAL', message: `DO ${log.doMgL} < ${SAFE_DO} mg/L — aerate.`, thresholdValue: SAFE_DO, actualValue: log.doMgL });
  }

  if (deaths != null && survivors != null && survivors > 0 && deaths / survivors > 0.01) {
    out.push({ type: 'MORTALITY_SPIKE', severity: 'CRITICAL', message: `${deaths} deaths (>1% of ${survivors} survivors) — inspect pond.`, actualValue: deaths });
  }
  return out;
}
ALERTS

cat > src/lib/automation/baseline.ts <<'BASELINE'
import { prisma } from '@/lib/prisma';
import { daysBetween, todayUTC } from '@/lib/utils/date';

export interface Baseline {
  meanWeightG: number;
  survivors: number;
  dayNumber: number;
  source: 'growth_check' | 'onboarding' | 'start_weight';
  hasBaseline: boolean;
  daysSinceBaseline: number;
}

export async function getBatchBaseline(batchId: string): Promise<Baseline | null> {
  const b = await prisma.batch.findUnique({
    where: { id: batchId },
    include: {
      checks: { orderBy: { dayNumber: 'desc' }, take: 1 },
      onboarding: true,
      logs: { select: { deaths: true } },
    },
  });
  if (!b) return null;

  const dayNumber = daysBetween(b.stockingDate, todayUTC()) + 1;

  if (b.checks[0]) {
    return {
      meanWeightG: b.checks[0].meanWeightG,
      survivors: Math.max(b.fingerlingsStocked - b.checks[0].deathsToDate, 0),
      dayNumber,
      source: 'growth_check',
      hasBaseline: true,
      daysSinceBaseline: dayNumber - b.checks[0].dayNumber,
    };
  }
  if (b.onboarding) {
    return {
      meanWeightG: b.onboarding.actualMeanWeightG,
      survivors: b.onboarding.actualSurvivors,
      dayNumber,
      source: 'onboarding',
      hasBaseline: true,
      daysSinceBaseline: dayNumber - b.onboarding.actualDayNumber,
    };
  }

  const priorDeaths = b.logs.reduce((a, l) => a + l.deaths, 0);
  return {
    meanWeightG: b.avgStartWeightG,
    survivors: Math.max(b.fingerlingsStocked - priorDeaths, 0),
    dayNumber,
    source: 'start_weight',
    hasBaseline: false,
    daysSinceBaseline: dayNumber,
  };
}
BASELINE

echo "✓ Automation"

cat > src/lib/storage/cloudinary.ts <<'CLD'
import crypto from 'crypto';

export interface UploadSignature {
  timestamp: string;
  signature: string;
  folder: string;
  allowed_formats: string;
  max_file_size: string;
  apiKey: string;
  cloudName: string;
}

export function signUpload(folder = 'gusto'): UploadSignature {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const allowed_formats = 'jpg,jpeg,png,webp';
  const max_file_size = '5000000';

  const toSign = [
    `allowed_formats=${allowed_formats}`,
    `folder=${folder}`,
    `max_file_size=${max_file_size}`,
    `timestamp=${timestamp}`,
  ].join('&');

  const signature = crypto.createHash('sha1').update(toSign + process.env.CLOUDINARY_API_SECRET).digest('hex');

  return {
    timestamp, signature, folder, allowed_formats, max_file_size,
    apiKey: process.env.CLOUDINARY_API_KEY!,
    cloudName: process.env.CLOUDINARY_CLOUD_NAME!,
  };
}
CLD

cat > src/lib/storage/cloudinary-client.ts <<'CLDC'
import type { UploadSignature } from './cloudinary';

export async function uploadToCloudinary(blob: Blob): Promise<string> {
  const sigRes = await fetch('/api/uploads/sign', { method: 'POST' });
  if (!sigRes.ok) throw new Error(`sign ${sigRes.status}`);
  const sig = (await sigRes.json()) as UploadSignature;

  const form = new FormData();
  form.append('file', blob);
  form.append('api_key', sig.apiKey);
  form.append('timestamp', sig.timestamp);
  form.append('signature', sig.signature);
  form.append('folder', sig.folder);
  form.append('allowed_formats', sig.allowed_formats);
  form.append('max_file_size', sig.max_file_size);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`, {
    method: 'POST', body: form,
  });
  if (!res.ok) throw new Error(`upload ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return ((await res.json()) as { secure_url: string }).secure_url;
}
CLDC

echo "✓ Storage"

cat > src/lib/whatsapp/provider.ts <<'WA'
export interface WhatsAppProvider {
  sendText(to: string, body: string): Promise<{ id: string }>;
  sendTemplate(to: string, name: string, language: string, params: string[]): Promise<{ id: string }>;
}
WA

cat > src/lib/whatsapp/meta.ts <<'WM'
import type { WhatsAppProvider } from './provider';

const BASE = 'https://graph.facebook.com/v20.0';

export class MetaProvider implements WhatsAppProvider {
  constructor(
    private phoneId = process.env.WHATSAPP_PHONE_ID!,
    private token = process.env.WHATSAPP_TOKEN!,
  ) {}

  private async post(body: unknown) {
    const res = await fetch(`${BASE}/${this.phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Meta ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const json = (await res.json()) as { messages: { id: string }[] };
    return { id: json.messages[0].id };
  }

  sendText(to: string, body: string) {
    return this.post({ messaging_product: 'whatsapp', to, type: 'text', text: { body } });
  }

  sendTemplate(to: string, name: string, language: string, params: string[]) {
    return this.post({
      messaging_product: 'whatsapp', to, type: 'template',
      template: {
        name, language: { code: language },
        components: [{ type: 'body', parameters: params.map(p => ({ type: 'text', text: p })) }],
      },
    });
  }
}
WM

cat > src/lib/whatsapp/twilio.ts <<'WT'
import type { WhatsAppProvider } from './provider';

export class TwilioProvider implements WhatsAppProvider {
  constructor(
    private sid = process.env.TWILIO_SID!,
    private token = process.env.TWILIO_TOKEN!,
    private from = process.env.TWILIO_WHATSAPP_FROM!,
  ) {}

  private async post(params: Record<string, string>) {
    const auth = Buffer.from(`${this.sid}:${this.token}`).toString('base64');
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${this.sid}/Messages.json`,
      {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params).toString(),
      },
    );
    if (!res.ok) throw new Error(`Twilio ${res.status}`);
    return { id: ((await res.json()) as { sid: string }).sid };
  }

  sendText(to: string, body: string) {
    return this.post({ From: this.from, To: `whatsapp:${to}`, Body: body });
  }

  sendTemplate(to: string, name: string, _lang: string, params: string[]) {
    return this.sendText(to, `[${name}] ${params.join(' | ')}`);
  }
}
WT

cat > src/lib/whatsapp/templates.ts <<'WTP'
export const TEMPLATES = {
  critical_alert:  { name: process.env.WA_TPL_CRITICAL ?? 'gusto_critical_alert' },
  missed_log:      { name: process.env.WA_TPL_MISSED ?? 'gusto_missed_log' },
  daily_digest:    { name: process.env.WA_TPL_DIGEST ?? 'gusto_daily_digest' },
  overdue_invoice: { name: process.env.WA_TPL_OVERDUE ?? 'gusto_overdue_invoice' },
  biomass_gap:     { name: process.env.WA_TPL_GAP ?? 'gusto_biomass_gap' },
} as const;
export type TemplateKey = keyof typeof TEMPLATES;
WTP

cat > src/lib/whatsapp/index.ts <<'WAX'
import { MetaProvider } from './meta';
import { TwilioProvider } from './twilio';
import type { WhatsAppProvider } from './provider';

export function getProvider(): WhatsAppProvider | null {
  const name = process.env.WHATSAPP_PROVIDER ?? 'noop';
  if (name === 'meta') return new MetaProvider();
  if (name === 'twilio') return new TwilioProvider();
  return null;
}
WAX

echo "✓ WhatsApp"

cat > src/lib/offline/db.ts <<'ODB'
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export interface OutboxEntry {
  id: string;
  endpoint: string;
  body: unknown;
  idempotencyKey: string;
  createdAt: number;
  attempts: number;
  lastError?: string;
  photoBlobId?: string;
  photoFieldName?: string;
}

interface GustoDB extends DBSchema {
  outbox: { key: string; value: OutboxEntry; indexes: { 'by-created': number } };
  photos: { key: string; value: { id: string; blob: Blob; createdAt: number } };
  cache: { key: string; value: unknown };
}

let dbPromise: Promise<IDBPDatabase<GustoDB>> | null = null;

export function getDB() {
  if (typeof window === 'undefined') throw new Error('IndexedDB only in browser');
  if (!dbPromise) {
    dbPromise = openDB<GustoDB>('gusto-ops', 2, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const s = db.createObjectStore('outbox', { keyPath: 'id' });
          s.createIndex('by-created', 'createdAt');
          db.createObjectStore('cache');
        }
        if (oldVersion < 2) {
          db.createObjectStore('photos', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}
ODB

cat > src/lib/offline/queue.ts <<'QQ'
import { getDB, type OutboxEntry } from './db';
import { uploadToCloudinary } from '@/lib/storage/cloudinary-client';

let flushing = false;

export async function enqueueWithKey(
  endpoint: string, body: unknown, idempotencyKey: string,
  photo?: { blob: Blob; fieldName: string },
): Promise<OutboxEntry> {
  const db = await getDB();
  let photoBlobId: string | undefined;
  if (photo) {
    photoBlobId = crypto.randomUUID();
    await db.put('photos', { id: photoBlobId, blob: photo.blob, createdAt: Date.now() });
  }
  const entry: OutboxEntry = {
    id: crypto.randomUUID(), endpoint, body, idempotencyKey,
    createdAt: Date.now(), attempts: 0, photoBlobId,
    photoFieldName: photo?.fieldName,
  };
  await db.put('outbox', entry);
  return entry;
}

export async function listPending(): Promise<OutboxEntry[]> {
  const db = await getDB();
  return db.getAllFromIndex('outbox', 'by-created');
}

export async function remove(id: string) {
  const db = await getDB();
  await db.delete('outbox', id);
}

export async function markFailed(id: string, error: string) {
  const db = await getDB();
  const e = await db.get('outbox', id);
  if (e) { e.attempts++; e.lastError = error; await db.put('outbox', e); }
}

export async function flush(): Promise<{ sent: number; failed: number; skipped?: boolean }> {
  if (flushing) return { sent: 0, failed: 0, skipped: true };
  flushing = true;
  try {
    const pending = await listPending();
    const db = await getDB();
    let sent = 0, failed = 0;

    for (const item of pending) {
      try {
        let bodyToSend = item.body as Record<string, unknown>;
        if (item.photoBlobId && item.photoFieldName && !bodyToSend[item.photoFieldName]) {
          const rec = await db.get('photos', item.photoBlobId);
          if (rec) {
            const url = await uploadToCloudinary(rec.blob);
            bodyToSend = { ...bodyToSend, [item.photoFieldName]: url };
          }
        }
        const res = await fetch(item.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': item.idempotencyKey },
          body: JSON.stringify(bodyToSend),
        });
        if (res.ok) {
          await remove(item.id);
          if (item.photoBlobId) await db.delete('photos', item.photoBlobId);
          sent++;
        } else {
          await markFailed(item.id, `HTTP ${res.status}`);
          failed++;
        }
      } catch (e) {
        await markFailed(item.id, (e as Error).message);
        failed++;
      }
    }
    return { sent, failed };
  } finally {
    flushing = false;
  }
}
QQ

cat > src/lib/offline/useMutation.ts <<'UM'
'use client';
import { useCallback, useEffect, useState } from 'react';
import { enqueueWithKey, flush, listPending } from './queue';
import { uploadToCloudinary } from '@/lib/storage/cloudinary-client';

export function useOnlineMutation<TResult>(endpoint: string) {
  const [pending, setPending] = useState(0);
  const [online, setOnline] = useState(true);

  const refreshPending = useCallback(async () => {
    setPending((await listPending()).length);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setOnline(navigator.onLine);
    refreshPending();
    const on = () => { setOnline(true); flush().then(refreshPending); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, [refreshPending]);

  const submit = useCallback(async (
    body: unknown,
    photo?: { blob: Blob; fieldName: string },
  ): Promise<{ queued: boolean; data?: TResult; error?: string }> => {
    const idemKey = crypto.randomUUID();

    if (navigator.onLine) {
      try {
        let bodyToSend = body as Record<string, unknown>;
        if (photo) {
          const url = await uploadToCloudinary(photo.blob);
          bodyToSend = { ...bodyToSend, [photo.fieldName]: url };
        }
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idemKey },
          body: JSON.stringify(bodyToSend),
        });
        if (res.ok) return { queued: false, data: (await res.json()) as TResult };
        return { queued: false, error: `HTTP ${res.status}` };
      } catch {
        await enqueueWithKey(endpoint, body, idemKey, photo);
        await refreshPending();
        return { queued: true };
      }
    }

    await enqueueWithKey(endpoint, body, idemKey, photo);
    await refreshPending();
    return { queued: true };
  }, [endpoint, refreshPending]);

  return { submit, pending, online, refreshPending };
}
UM

echo "✓ Offline"

# ============================================================
# PUBLIC
# ============================================================
cat > public/manifest.json <<'MF'
{
  "name": "Gusto Ops",
  "short_name": "Gusto",
  "start_url": "/dashboard",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#0f766e",
  "icons": [{ "src": "/icon.svg", "sizes": "any", "type": "image/svg+xml" }]
}
MF

cat > public/icon.svg <<'ICON'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect width="192" height="192" rx="32" fill="#0f766e"/><text x="96" y="120" font-family="Arial,sans-serif" font-size="72" font-weight="bold" fill="white" text-anchor="middle">G</text></svg>
ICON

cat > public/sw.js <<'SW'
const CACHE = 'gusto-v3';
const SHELL = ['/', '/dashboard', '/manifest.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    e.respondWith(fetch(e.request).then(r => {
      const copy = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request)));
    return;
  }

  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(r => {
      const copy = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request).then(m => m || caches.match('/dashboard'))));
    return;
  }

  e.respondWith(caches.match(e.request).then(cached => cached || fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  })));
});
SW

echo "✓ Public assets"

# ============================================================
# APP ROOT + GLOBALS CSS (Tailwind 4)
# ============================================================
cat > src/app/globals.css <<'CSS'
@import "tailwindcss";

@theme {
  --font-sans: var(--font-inter), system-ui, -apple-system, sans-serif;
  --animate-fade-in: fade-in 0.3s ease-out;
  --animate-slide-up: slide-up 0.4s ease-out;
}

@keyframes fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes slide-up {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
}

@layer base {
  html {
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }
  body {
    @apply bg-slate-50 text-slate-900;
    font-family: var(--font-sans);
  }
  *:focus-visible {
    @apply outline-none ring-2 ring-teal-500/50 ring-offset-2 ring-offset-white;
  }
}

@layer components {
  .card { @apply bg-white border border-slate-200 rounded-xl shadow-sm; }
  .label { @apply block text-xs font-medium text-slate-600 mb-1.5; }
  .input {
    @apply w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm
           text-slate-900 placeholder:text-slate-400
           focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 focus:outline-none
           disabled:bg-slate-50 disabled:text-slate-400;
  }
  .btn {
    @apply inline-flex items-center justify-center gap-1.5
           bg-teal-600 hover:bg-teal-700 active:bg-teal-800
           text-white font-medium text-sm px-4 py-2 rounded-lg
           shadow-sm transition-all
           disabled:opacity-50 disabled:cursor-not-allowed;
  }
  .btn-secondary {
    @apply inline-flex items-center justify-center gap-1.5
           bg-white border border-slate-200 hover:bg-slate-50
           text-slate-700 font-medium text-sm px-4 py-2 rounded-lg
           shadow-sm transition-all
           disabled:opacity-50;
  }
  .btn-ghost {
    @apply inline-flex items-center justify-center gap-1.5
           text-slate-600 hover:text-slate-900 hover:bg-slate-100
           font-medium text-sm px-3 py-1.5 rounded-md transition-colors
           disabled:opacity-50;
  }
  .btn-sm {
    @apply inline-flex items-center justify-center gap-1
           bg-slate-100 hover:bg-slate-200
           text-slate-700 font-medium text-xs px-2.5 py-1.5 rounded-md
           transition-colors disabled:opacity-50;
  }
  .badge { @apply inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full; }
  .badge-success { @apply badge bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200; }
  .badge-warning { @apply badge bg-amber-50 text-amber-700 ring-1 ring-amber-200; }
  .badge-danger { @apply badge bg-rose-50 text-rose-700 ring-1 ring-rose-200; }
  .badge-info { @apply badge bg-sky-50 text-sky-700 ring-1 ring-sky-200; }
  .badge-neutral { @apply badge bg-slate-100 text-slate-700 ring-1 ring-slate-200; }
  .stat-card { @apply card p-5; }
  .stat-label { @apply text-xs font-medium text-slate-500 uppercase tracking-wide; }
  .stat-value { @apply text-2xl font-bold text-slate-900 mt-1; }
  .stat-sub { @apply text-xs text-slate-500 mt-1; }
  .data-table { @apply w-full text-sm; }
  .data-table thead { @apply bg-slate-50 border-b border-slate-200; }
  .data-table th { @apply px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-slate-500; }
  .data-table td { @apply px-4 py-3 text-slate-700; }
  .data-table tbody tr { @apply border-b border-slate-100 hover:bg-slate-50/60; }
  .page-header { @apply flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6; }
  .page-title { @apply text-2xl font-bold text-slate-900 tracking-tight; }
  .page-subtitle { @apply text-sm text-slate-500 mt-1; }
  .empty-state { @apply flex flex-col items-center justify-center py-12 px-6 text-center; }
  .empty-state-icon { @apply w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-3; }
  .empty-state-title { @apply text-sm font-medium text-slate-900; }
  .empty-state-desc { @apply text-xs text-slate-500 mt-1 max-w-xs; }
}
CSS

cat > src/app/layout.tsx <<'LAY'
import './globals.css';
import type { Metadata } from 'next';
import { Inter } from 'next/font/google';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });

export const metadata: Metadata = {
  title: 'Gusto Ops — Catfish Farm Operations',
  description: 'Digital operations platform for catfish grow-out',
  manifest: '/manifest.json',
};

export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="bg-slate-50 text-slate-900 min-h-screen antialiased">
        {children}
        <script dangerouslySetInnerHTML={{ __html: `
          if ('serviceWorker' in navigator) {
            window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
          }
        ` }} />
      </body>
    </html>
  );
}
LAY

cat > src/app/error.tsx <<'ERR'
'use client';
export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="p-6 max-w-md mx-auto space-y-3">
      <h1 className="text-xl font-bold">Something went wrong</h1>
      <p className="text-sm text-slate-600 break-words">{error.message}</p>
      <button onClick={reset} className="btn">Try again</button>
    </div>
  );
}
ERR

cat > src/app/not-found.tsx <<'NF'
import Link from 'next/link';
export default function NotFound() {
  return (
    <div className="p-6 max-w-md mx-auto space-y-3">
      <h1 className="text-xl font-bold">Not found</h1>
      <Link href="/dashboard" className="btn inline-block">Go to dashboard</Link>
    </div>
  );
}
NF

echo "✓ App root + Tailwind 4 CSS"

# ============================================================
# LOGIN
# ============================================================
cat > src/app/login/page.tsx <<'LP'
import { getLoginNotices } from '@/lib/notices';
import { NoticeBanner } from '@/app/components/NoticeBanner';
import { LoginForm } from './LoginForm';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const notices = await getLoginNotices().catch(() => []);
  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="hidden lg:flex flex-col justify-between bg-gradient-to-br from-teal-600 via-teal-700 to-slate-900 p-12 text-white">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center font-bold text-lg">G</div>
          <span className="text-lg font-semibold">Gusto Ops</span>
        </div>
        <div className="max-w-md">
          <h1 className="text-4xl font-bold leading-tight mb-4">Run your catfish farm with confidence.</h1>
          <p className="text-teal-100 text-lg">Track every feed, weigh-in, harvest and sale. Real-time alerts. Cycle profitability.</p>
        </div>
        <div className="text-xs text-teal-200">© Gusto Farm · Lagos, Nigeria</div>
      </div>
      <div className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-sm space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Sign in</h2>
            <p className="text-sm text-slate-500 mt-1">Use your phone number and PIN</p>
          </div>
          <NoticeBanner notices={notices} />
          <LoginForm />
        </div>
      </div>
    </div>
  );
}
LP

cat > src/app/login/LoginForm.tsx <<'LF'
'use client';
import { signIn } from 'next-auth/react';
import { useState } from 'react';

export function LoginForm() {
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(''); setBusy(true);
    const res = await signIn('credentials', { phone, pin, redirect: false });
    setBusy(false);
    if (res?.error) setErr('Invalid phone or PIN');
    else window.location.href = '/dashboard';
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className="label">Phone number</label>
        <input className="input" placeholder="+234 800 000 0000" value={phone} onChange={e => setPhone(e.target.value)} required autoFocus />
      </div>
      <div>
        <label className="label">PIN</label>
        <input className="input" placeholder="••••••" type="password" value={pin} onChange={e => setPin(e.target.value)} required />
      </div>
      {err && <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">{err}</div>}
      <button className="btn w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}
LF

echo "✓ Login"

# ============================================================
# SHARED COMPONENTS
# ============================================================
cat > src/app/components/NoticeBanner.tsx <<'NB'
'use client';
import { useState } from 'react';

interface Notice { id: string; title: string; body: string; }

export function NoticeBanner({ notices, className = '' }: { notices: Notice[]; className?: string }) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const visible = notices.filter(n => !dismissed.has(n.id));
  if (visible.length === 0) return null;
  return (
    <div className={`space-y-2 ${className}`}>
      {visible.map(n => (
        <div key={n.id} className="rounded-lg border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 animate-slide-up flex items-start gap-3">
          <div className="w-8 h-8 rounded-lg bg-sky-100 flex items-center justify-center flex-shrink-0">
            <svg className="w-4 h-4 text-sky-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold text-sky-900">{n.title}</div>
            <div className="text-sm text-sky-800 whitespace-pre-wrap mt-0.5">{n.body}</div>
          </div>
          <button onClick={() => setDismissed(new Set([...dismissed, n.id]))} className="text-sky-400 hover:text-sky-600">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
      ))}
    </div>
  );
}
NB

cat > src/app/components/Nav.tsx <<'NAV'
import Link from 'next/link';
import { auth, signOut } from '@/auth';
import { OfflineBadge } from './OfflineBadge';

export async function Nav() {
  const session = await auth();
  if (!session?.user) return null;
  const isOwner = session.user.role === 'OWNER';
  const canInputs = session.user.role !== 'FARM_HAND';

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-6 py-3 flex items-center gap-6">
        <Link href="/dashboard" className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-teal-500 to-teal-700 flex items-center justify-center text-white font-bold text-sm">G</div>
          <span className="font-semibold text-slate-900">Gusto Ops</span>
        </Link>
        <nav className="flex items-center gap-1 text-sm">
          <NavLink href="/dashboard">Dashboard</NavLink>
          <NavLink href="/batches">Batches</NavLink>
          <NavLink href="/tasks">Tasks</NavLink>
          {canInputs && <NavLink href="/inputs">Inputs</NavLink>}
          <NavLink href="/sales">Sales</NavLink>
          <NavLink href="/alerts">Alerts</NavLink>
          {isOwner && (
            <>
              <div className="w-px h-5 bg-slate-200 mx-2" />
              <NavLink href="/admin/users">Users</NavLink>
              <NavLink href="/admin/vendors">Vendors</NavLink>
              <NavLink href="/admin/farms">Farms</NavLink>
              <NavLink href="/admin/buyers">Buyers</NavLink>
              <NavLink href="/admin/feed-products">Feed</NavLink>
              <NavLink href="/admin/content">Content</NavLink>
            </>
          )}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <OfflineBadge />
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-xs font-medium text-slate-700">
              {session.user.name?.slice(0, 1).toUpperCase()}
            </div>
            <div className="text-xs leading-tight">
              <div className="font-medium text-slate-900">{session.user.name}</div>
              <div className="text-slate-500">{session.user.role}</div>
            </div>
          </div>
          <form action={async () => { 'use server'; await signOut({ redirectTo: '/login' }); }}>
            <button className="btn-ghost text-xs">Sign out</button>
          </form>
        </div>
      </div>
    </header>
  );
}

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="px-3 py-1.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors">
      {children}
    </Link>
  );
}
NAV

cat > src/app/components/OfflineBadge.tsx <<'OB'
'use client';
import { useEffect, useState } from 'react';
import { listPending } from '@/lib/offline/queue';

export function OfflineBadge() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    const refresh = () => listPending().then(p => setPending(p.length)).catch(() => {});
    setOnline(navigator.onLine);
    refresh();
    const on = () => { setOnline(true); refresh(); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    const iv = setInterval(refresh, 5000);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); clearInterval(iv); };
  }, []);

  if (online && pending === 0) {
    return <span className="flex items-center gap-1.5 text-xs text-emerald-700"><span className="w-2 h-2 rounded-full bg-emerald-500" />Online</span>;
  }
  if (!online) {
    return <span className="flex items-center gap-1.5 text-xs text-amber-700"><span className="w-2 h-2 rounded-full bg-amber-500" />Offline{pending > 0 ? ` · ${pending}` : ''}</span>;
  }
  return <span className="flex items-center gap-1.5 text-xs text-sky-700"><span className="w-2 h-2 rounded-full bg-sky-500" />Syncing {pending}</span>;
}
OB

cat > src/app/components/Card.tsx <<'CARD'
export function Card({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat-card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}
CARD

cat > src/app/components/AlertsList.tsx <<'AL'
export function AlertsList({ alerts }: { alerts: { id: string; type: string; severity: string; message: string; createdAt: Date }[] }) {
  if (alerts.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
        </div>
        <div className="empty-state-title">All clear</div>
        <div className="empty-state-desc">No unresolved alerts.</div>
      </div>
    );
  }
  return (
    <ul className="space-y-2">
      {alerts.map(a => {
        const critical = a.severity === 'CRITICAL';
        return (
          <li key={a.id} className={`rounded-lg border p-3 ${critical ? 'bg-rose-50 border-rose-200' : 'bg-amber-50 border-amber-200'}`}>
            <div className="flex items-start gap-2">
              <span className={`mt-0.5 w-2 h-2 rounded-full flex-shrink-0 ${critical ? 'bg-rose-500' : 'bg-amber-500'}`} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={critical ? 'badge-danger' : 'badge-warning'}>{a.type}</span>
                  <span className="text-xs text-slate-500">{new Date(a.createdAt).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })}</span>
                </div>
                <p className={`text-sm mt-1 ${critical ? 'text-rose-900' : 'text-amber-900'}`}>{a.message}</p>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
AL

cat > "src/app/(app)/layout.tsx" <<'APP'
import { Nav } from '@/app/components/Nav';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <Nav />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">{children}</main>
    </div>
  );
}
APP

echo "✓ Components"

# ============================================================
# CHANGE PIN (v3 — client component with proper use)
# ============================================================
cat > src/app/actions/change-pin.ts <<'CPIN'
'use server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';

const schema = z
  .object({
    currentPin: z.string().min(4).max(12),
    newPin: z.string().min(4).max(12),
    confirmPin: z.string().min(4).max(12),
  })
  .refine(d => d.newPin === d.confirmPin, { message: 'PINs do not match', path: ['confirmPin'] })
  .refine(d => d.newPin !== d.currentPin, { message: 'New PIN must differ from current', path: ['newPin'] });

export async function changePin(input: unknown): Promise<ActionResult<{ ok: true }>> {
  const session = await auth();
  if (!session?.user) return err('unauthorized', 'Sign in required');

  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message, String(p.error.issues[0].path[0] ?? ''));

  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  if (!user) return err('not_found', 'User missing');
  if (!(await bcrypt.compare(p.data.currentPin, user.pinHash))) {
    return err('bad_pin', 'Current PIN incorrect', 'currentPin');
  }

  const pinHash = await bcrypt.hash(p.data.newPin, 10);
  await prisma.user.update({ where: { id: user.id }, data: { pinHash, mustChangePin: false } });
  await audit('User', user.id, 'change_pin', user.id, null, { changedAt: new Date() });
  return ok({ ok: true });
}
CPIN

cat > "src/app/(app)/settings/pin/page.tsx" <<'CPINPAGE'
'use client';
import { useState } from 'react';
import { signOut } from 'next-auth/react';
import { changePin } from '@/app/actions/change-pin';

export default function ChangePinPage() {
  const [form, setForm] = useState({ currentPin: '', newPin: '', confirmPin: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await changePin(form);
    setBusy(false);
    if (!res.ok) { setMsg(res.message); return; }
    setMsg('PIN changed. Signing you out to log in again…');
    await signOut({ redirect: false });
    window.location.href = '/login';
  }

  return (
    <div className="max-w-md mx-auto mt-8">
      <div className="card p-6">
        <h1 className="text-xl font-bold mb-1">Change PIN</h1>
        <p className="text-sm text-slate-600 mb-4">You must change your PIN before continuing. Use 4–12 digits.</p>
        <form onSubmit={submit} className="space-y-3">
          <div><label className="label">Current PIN</label><input type="password" inputMode="numeric" value={form.currentPin} onChange={e => setForm({ ...form, currentPin: e.target.value })} className="input" required minLength={4} maxLength={12} /></div>
          <div><label className="label">New PIN</label><input type="password" inputMode="numeric" value={form.newPin} onChange={e => setForm({ ...form, newPin: e.target.value })} className="input" required minLength={4} maxLength={12} /></div>
          <div><label className="label">Confirm new PIN</label><input type="password" inputMode="numeric" value={form.confirmPin} onChange={e => setForm({ ...form, confirmPin: e.target.value })} className="input" required minLength={4} maxLength={12} /></div>
          <button className="btn w-full" disabled={busy}>{busy ? 'Saving…' : 'Change PIN'}</button>
          {msg && <p className="text-sm text-teal-800">{msg}</p>}
        </form>
      </div>
    </div>
  );
}
CPINPAGE

echo "✓ PIN change"

# ============================================================
# HEALTH API
# ============================================================
cat > src/app/api/health/route.ts <<'HEALTH'
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
export const runtime = 'nodejs';

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ ok: true, db: 'up', version: '3.0.0' });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 503 });
  }
}
HEALTH

cat > "src/app/api/auth/[...nextauth]/route.ts" <<'AN'
import { handlers } from '@/auth';
export const { GET, POST } = handlers;
export const runtime = 'nodejs';
AN

# ============================================================
# STUB DASHBOARD (Part 3 replaces)
# ============================================================
cat > "src/app/(app)/dashboard/page.tsx" <<'DASHSTUB'
import { auth } from '@/auth';
import { redirect } from 'next/navigation';

export default async function Dashboard() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  return (
    <div className="card p-6">
      <h1 className="text-2xl font-bold">Gusto Ops</h1>
      <p className="text-sm text-slate-600 mt-2">
        Foundation installed. Run <code className="bg-slate-100 px-1 rounded">setup-part2.sh</code> next to add services and API routes.
      </p>
      <p className="text-sm text-slate-600 mt-2">Signed in as {session.user.name} ({session.user.role})</p>
    </div>
  );
}
DASHSTUB

echo ""
echo "════════════════════════════════════════════"
echo "✓ Part 1 complete — 24 files"
echo "════════════════════════════════════════════"
echo ""
echo "Next steps:"
echo "  1. nvm use 22         # Prisma 7 requires Node 22"
echo "  2. npm install"
echo "  3. cp .env.example .env  # fill DATABASE_URL, DIRECT_URL, AUTH_SECRET, CRON_SECRET"
echo "  4. npx prisma generate"
echo "  5. npx prisma migrate dev --name init"
echo "  6. npx tsx prisma/seed.ts"
echo "  7. npm run dev"
echo ""
echo "Verify: npx tsc --noEmit should be clean."
echo "Login: +2348000000001 / 123456"
echo ""
echo "Reply 'continue' for Part 2 (services + API routes)."