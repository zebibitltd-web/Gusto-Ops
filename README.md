# Gusto Ops

Digital operations platform for catfish grow-out. Replaces the paper feeding worksheet with enforced actuals, automatic SGR/FCR, WhatsApp alerts, harvest reconciliation, multi-site scoping, and a complete task management system.

**Stack:** Next.js 16.4 · TypeScript 5.9 · Prisma 6.19 · PostgreSQL (Neon) · NextAuth v5 · Tailwind CSS 4.1 · React 19 · Recharts 3.6

---

## Features

### Operations
- Daily feed log (AM + PM) with water quality (pH, TAN, DO), deaths, photo
- Growth checks with auto SGR / FCR / recommended feed
- Harvest with grade lines, live/delivered weight, photo
- Sales with grade lines, invoices, payment tracking
- Batch close-out with final FCR, survival, cost/kg, reconciliation gap
- Input receipts from vendors with feed dropdown + auto-protein + stock updates
- Task system: create, assign, filter, complete, skip, recurring templates
- Dashboard charts (growth, FCR, feed, mortality, water)
- Harvest projections with confidence ranges and feed-required forecast
- Offline-first PWA (forms queue in IndexedDB, sync on reconnect)

### Buyers (Manager + Owner)
- `/buyers` — create buyers, edit credit limits, view purchase history
- Stats per buyer: total spent, outstanding balance, credit limit, last purchase

### Admin (Owner only)
- `/admin/users` — create users, reset PINs, deactivate accounts
- `/admin/vendors` — supplier directory
- `/admin/farms` — add sites and ponds
- `/admin/feed-products` — feed catalog with stock adjustment
- `/admin/content` — notices and WhatsApp templates
- `/admin` — dashboard with 7 navigation cards

### Multi-site
- Every query scoped by site access
- OWNER sees all sites · MANAGER scoped to assigned sites · FARM_HAND scoped to primary site

---

## Setup

### Prerequisites
- Node 20+ (`node -v`)
- Git Bash or WSL on Windows
- Accounts (free tiers): [Neon](https://neon.tech), [Cloudinary](https://cloudinary.com), [Vercel](https://vercel.com)

### Installation

1. **Get the code**

   Clone or extract into `gusto-ops/`.

2. **Install dependencies**

   ```bash
   cd gusto-ops
   npm install
