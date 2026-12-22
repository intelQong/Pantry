<div align="center">

<img src="public/icon.svg" alt="Pantry app icon" width="112" height="112" />

# Pantry

### The grocery list that learns when you'll run out.

A shared restock app for a household. Pantry learns how fast you use each staple, reminds you
before it runs out, and keeps one shopping list in sync on every phone, including offline in the shop.

[![License: MIT](https://img.shields.io/badge/license-MIT-2ea44f?style=flat-square)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-353%20passing-2ea44f?style=flat-square&logo=vitest&logoColor=white)](#-testing)
[![Test and deploy](https://github.com/intelQong/Pantry/actions/workflows/deploy.yml/badge.svg)](https://github.com/intelQong/Pantry/actions/workflows/deploy.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](tsconfig.json)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1-F38020?style=flat-square&logo=cloudflare&logoColor=white)](https://developers.cloudflare.com/workers/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![PWA](https://img.shields.io/badge/PWA-iOS%20%26%20Android-5A0FC8?style=flat-square&logo=pwa&logoColor=white)](#-deployment)

[**Features**](#-features) · [**How it works**](#-how-it-works) · [**Quick start**](#-quick-start) · [**Deployment**](#-deployment) · [**API**](#-api-reference) · [**Design doc**](docs/DESIGN.md)

<br />

| Today | Shopping list, mid-shop | Inventory |
| :---: | :---: | :---: |
| <img src="screenshots/home.png" alt="Today screen: counts to buy, running low, stocked and bills due, then what is running low" width="240" /> | <img src="screenshots/list.png" alt="Shopping list with three items ticked off, prices beside them and a Done shopping button" width="240" /> | <img src="screenshots/inventory.png" alt="Inventory screen: each item as a jar that empties as it runs out" width="240" /> |
| **Stats** | **Bills** | **Dark mode** |
| <img src="screenshots/insights.png" alt="Stats screen: spending by month" width="240" /> | <img src="screenshots/bills.png" alt="Bills screen: the grocery bill due this month, the running one, and utilities" width="240" /> | <img src="screenshots/home-dark.png" alt="Today screen in dark mode" width="240" /> |

</div>

---

## Table of contents

- [Overview](#-overview)
- [Features](#-features)
- [How it works](#-how-it-works)
- [Architecture](#-architecture)
- [Tech stack](#-tech-stack)
- [Quick start](#-quick-start)
- [Configuration](#-configuration)
- [Deployment](#-deployment)
- [Testing](#-testing)
- [API reference](#-api-reference)
- [Project structure](#-project-structure)
- [Security](#-security)
- [Known limitations and roadmap](#-known-limitations-and-roadmap)
- [Documentation](#-documentation)
- [Credits and license](#-credits-and-license)

---

## 🧭 Overview

Most grocery apps are lists you have to keep up to date by hand. Pantry is built around
one rule:

> [!IMPORTANT]
> **Ticking an item off the list is the only data entry.**
> There is no separate "log what you used" step, because people stop doing that within a week.

That one tap records a purchase. From the purchase history, Pantry learns each item's
restock interval, works out when the item will next be due, and sends a push reminder
to each household member at a time that suits them. Every reminder, chart and history
entry is read from those same purchase records.

|   | |
|---|---|
| **Who it's for** | A household of two or more sharing one grocery run, on iPhone and Android |
| **Delivery** | Installable Progressive Web App, with no app store needed |
| **Hosting** | Cloudflare Workers and D1. A household fits comfortably in the free tier. |
| **Currency** | Bangladeshi Taka (৳), stored as integer poisha |

---

## ✨ Features

<table>
<tr>
<td width="50%" valign="top">

#### 🧠 Learns your rhythm
Each item gets a restock interval learned from the **median** gap between real purchases.
One bulk buy or one missed week doesn't throw it off.

#### 🔔 Reminds you at the right time
Each person gets a push digest at their own hour, on their own days, in their own
timezone and outside their own quiet hours.

#### 🛒 One shared list
Anyone can add to it. Everyone else is told when something is added or bought, and a
whole shop is rolled into one running notification.

#### ✅ Tick as you shop
The list is in aisle order with large tick circles. Add a price to anything you tick, tap
again to undo, and log the trip's total at the end. The screen stays awake while you shop.

</td>
<td width="50%" valign="top">

#### 📶 Works without signal
Every screen opens from its last saved copy, with unsent changes shown on top. Every write
is queued until it can be sent, and each one stays with the person who made it.

#### 📊 Spending insights
Spending by category and by day, week or month, plus how fast each item is used. A
receipt total can be split across the items it paid for.

#### 🧾 Bills, kept apart
The Bills screen leads with last month's groceries, the bill due now. Gas, electricity
and wifi are paid up front, so they never count towards spending or the grocery bill. The gas cylinder has no due date,
because it lasts as long as it lasts.

#### 🥫 Product icons and audit trail
Every item gets an icon picked from its name, on its category's colour ("Masoor Dal" and "moong dal"
both show lentils). Every past shop can be corrected afterwards, and every deletion is
recorded in an append-only log.

</td>
</tr>
</table>

---

## ⚙️ How it works

### The core loop

```mermaid
flowchart LR
  A["🛒 Tap 'bought'<br/>on the list"] --> B["📝 Purchase<br/>recorded"]
  B --> C["⏱️ Restock clock<br/>restarts"]
  C --> D["🧠 Interval<br/>re-learned"]
  D --> E["📅 Next due<br/>date set"]
  E --> F["🔔 Push reminder<br/>when due"]
  F --> A
```

### Restock status

| Status | Meaning |
|---|---|
| 🟢 `ok` | Well within its interval |
| 🟡 `due_soon` | Within the member's lead time of the interval |
| 🟠 `due` | The interval has passed |
| 🔴 `overdue` | One and a half intervals have passed |

### Interval learning

After each purchase, the interval is recalculated as the **median gap between purchases**:

- It needs **at least three purchases** before it learns anything.
- It is **clamped to 1–365 days**.
- A new interval is adopted only if it moves the interval by **more than 20%**, so normal
  week-to-week noise doesn't make it churn.
- Any interval can be **locked by hand**. A wifi bill, for example, stays at 30 days
  even when it is paid late.

### Money model

All prices are stored as integers in minor units (poisha), never as floats. Everything
that isn't a utility counts as groceries. A month's groceries form **one bill, settled
the following month**, like a credit-card statement. Utilities are paid up front and
stay out of every spending figure. They appear only on the Bills screen, next to the
grocery bill and never inside it.

---

## 🏗️ Architecture

```mermaid
flowchart LR
  subgraph phones["📱 Phones: installed PWA"]
    iphone["iPhone<br/>Safari 16.4+"]
    android["Android<br/>Chrome"]
  end

  subgraph cf["☁️ Cloudflare"]
    assets["Static assets<br/>(SPA)"]
    worker["Hono Worker<br/>/api/*"]
    d1[("D1<br/>SQLite")]
    cron["Hourly cron"]
  end

  push["Web Push services<br/>Apple · Google · Mozilla"]

  iphone & android -->|"/api/*"| worker
  iphone & android -.->|"app shell"| assets
  worker <--> d1
  cron --> worker
  worker -->|"aes128gcm + VAPID"| push
  push -.-> iphone & android
```

### Reliability guarantees

Where a silent failure would corrupt data, the guard lives in the database and not only
in application code.

| Guarantee | How it's enforced |
|---|---|
| **Buying is idempotent** | Each write in the buy transaction is conditional on the list entry still being `pending`, and the status flip runs last. A double-tap, a retry or a replayed offline action records exactly one purchase. |
| **No duplicates on the list** | Partial unique indexes stop the same item, or the same free-text name in any letter case, from being on the list twice. Item names are unique regardless of case. |
| **Offline purchases keep their real time** | A purchase is timestamped when it is tapped, not when it syncs, so learned intervals aren't skewed by when the signal came back. |
| **One bad record can't silence the household** | Each push subscription, and each member in the reminder sweep, is handled in isolation. |
| **Deletions leave a trace** | Deleting an item saves a snapshot of it and its purchase history to the audit log, in the same transaction as the delete. |

> [!NOTE]
> Push uses the `aes128gcm` encoding only. iOS rejects the older `aesgcm` encoding **without
> any error**, so a library that uses it works on Android and quietly does nothing on iPhone.
> `test/push-encryption.test.ts` decrypts real payloads with a separate RFC 8291
> implementation to catch this. See [AGENTS.md](AGENTS.md#web-push-read-this-before-changing-anything-about-notifications).

---

## 🧰 Tech stack

| Layer | Choice |
|---|---|
| **Runtime** | Cloudflare Workers |
| **API** | Hono 4 |
| **Database** | Cloudflare D1 (SQLite), with 14 versioned migrations |
| **Client** | React 19, TypeScript, Vite, Tailwind CSS 4, styled to Apple's iOS Human Interface Guidelines |
| **Push** | Web Push via `web-push-neo` (`aes128gcm` with VAPID) |
| **Tests** | Vitest 4 with `@cloudflare/vitest-pool-workers`, running a real Worker against a real D1 |

There are **four runtime dependencies**: `hono`, `react`, `react-dom` and `web-push-neo`.
The app uses no chart, component, state-management or date library.

---

## 🚀 Quick start

**You need:** Node.js 22+ and a Cloudflare account (the free tier is enough).

```bash
# 1. Install dependencies
npm install

# 2. Set up local secrets (see Configuration below)
cp .dev.vars.example .dev.vars
echo 'ACCESS_OFF=true' >> .dev.vars   # nothing sits in front of the Worker locally

# 3. Create the local database
npm run db:migrate:local
```

Run the Worker and the client in **two terminals**:

```bash
npm run dev:worker   # API and local D1 on http://localhost:8787
npm run dev          # Vite client on http://localhost:5173, proxying /api to the Worker
```

Open **http://localhost:5173**. The first run walks you through setting up the household.

> [!TIP]
> Local D1 state lives in `.wrangler/state/v3/d1`. Delete that folder to start over with
> an empty database.

### Commands

| Command | What it does |
|---|---|
| `npm test` | Run the full test suite |
| `npm run test:watch` | Run tests in watch mode |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | Production build |
| `npm run deploy` | Build and deploy to Cloudflare |
| `npm run db:migrate:local` | Apply migrations to the local database |
| `npm run db:migrate:remote` | Apply migrations to the production database |
| `npx wrangler types` | Regenerate binding types after editing `wrangler.jsonc` |
| `node scripts/render-icons.mjs` | Re-render the app icons from `scripts/icons/` |
| `node scripts/product-icons.mjs` | Rebuild the bundled product icons after changing `src/client/lib/productIcon.ts` |

---

## 🔧 Configuration

| Variable | Purpose |
|---|---|
| `SESSION_SECRET` | Signs session cookies. Generate one with `openssl rand -base64 32`. |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | The Web Push key pair. Generate it once with `web-push-neo`. |
| `VAPID_SUBJECT` | A `mailto:` contact address for push services |
| `ACCESS_TEAM` / `ACCESS_AUD` | Your Cloudflare Access team address and the application's audience tag. These aren't secret and are set under `vars` in `wrangler.jsonc`. |
| `ACCESS_OFF` | Set it to `true` **only in `.dev.vars` and tests**, where there is no Access in front of the Worker. Never set it in production. |

Use `.dev.vars` locally (it is git-ignored). In production, use `npx wrangler secret put <NAME>`.

> [!WARNING]
> **Keep the VAPID key pair for good.** Rotating it invalidates every phone's push
> subscription, and each person would have to subscribe again.

---

## ☁️ Deployment

```bash
npx wrangler login
npx wrangler d1 create pantry-db       # put the returned database_id in wrangler.jsonc
npm run db:migrate:remote
npx wrangler secret put SESSION_SECRET  # repeat for the three VAPID_* secrets
npm run deploy
```

Then, in **Cloudflare Zero Trust**, add an Access application for the app's hostname,
with a passkey login and a policy that lets in only your household. Put your team
address and the application's audience tag in `ACCESS_TEAM` and `ACCESS_AUD` in
`wrangler.jsonc`, then deploy again.

> [!IMPORTANT]
> On iPhone, notifications work only after the app is **added to the Home Screen**
> (iOS 16.4 or later).

**Cost:** two users fit well within the free tier. Expect about 24 cron runs and a few
dozen requests a day, against free limits of 100k Worker requests a day and 5M D1 row
reads a day.

The full step-by-step guide, including how to check that push really works, is in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

### Automatic deploys

Every push to `main` is tested and then deployed by
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). Pull requests are tested
but not deployed. The workflow applies any new D1 migrations, then runs `npm run deploy`
from a full clone, so the version in Settings counts every commit.

It needs two repository secrets, set under **Settings → Secrets and variables → Actions**:

| Secret | Where to get it |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare dashboard → **My Profile → API Tokens → Create Token**. Start from the **Edit Cloudflare Workers** template and add **Account → D1 → Edit**. |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare dashboard → **Workers & Pages**. It's shown on the right of the overview. |

Secrets like `SESSION_SECRET` and the VAPID keys stay in Wrangler's secret store, and a
deploy keeps them.

---

## 🧪 Testing

```bash
npm test && npm run typecheck
```

```text
 Test Files  25 passed (25)
      Tests  353 passed (353)
```

The tests run inside a **real Worker runtime against a real D1 database**, not mocks.
Each test file gets its own isolated database. Coverage includes:

- **Restock engine:** status thresholds, median learning, the 20% guard and timezone helpers
- **Idempotency:** double-taps, retries and replayed offline purchases
- **Household isolation:** no query reaches outside its household
- **Push:** round-trip decryption with a separate RFC 8291 implementation, plus pruning of dead subscriptions
- **Offline sync:** outbox ordering and replay, and work kept with the member who did it
- **Sign-in:** Cloudflare Access token checks, and writes refused under the wrong profile
- **Money and bills:** integer arithmetic, and utilities kept out of spending

---

## 📡 API reference

Every route is under `/api` and returns JSON. Errors have one shape:

```json
{ "error": "snake_case_code", "message": "Human-readable sentence." }
```

*Session* means a signed-in device. *Member* means a profile has also been chosen, which
any action attributed to a person requires.

<details>
<summary><b>Show all endpoints</b></summary>
<br />

| Method | Path | Requires |
|---|---|---|
| `GET` | `/session` | none |
| `POST` | `/setup` | none (first run only) |
| `GET` | `/login` (returns to the app once signed in) | none |
| `POST` | `/logout` | none |
| `POST` | `/profile` | session |
| `GET` | `/items` · `/categories` | session |
| `GET` | `/today` | member |
| `POST` | `/items` | member |
| `PATCH` | `/items/:id` | session |
| `DELETE` | `/items/:id` | member |
| `GET` | `/list` | session |
| `POST` | `/list` | member |
| `PATCH` | `/list/:id` | session |
| `DELETE` | `/list/:id` | member |
| `POST` | `/list/:id/skip` | session |
| `POST` | `/list/:id/bought` | member |
| `GET` | `/purchases` · `/items/:id/purchases` | session |
| `POST` · `PATCH` | `/purchases` | member |
| `DELETE` | `/purchases/:id` | member |
| `GET` | `/insights` · `/audit-log` | session |
| `GET` | `/push/key` | none |
| `POST` | `/push/subscribe` · `/push/test` | member |
| `GET` | `/health` | none |

</details>

---

## 🗂️ Project structure

```text
pantry/
├── migrations/            D1 schema and migrations (0001_init.sql is the annotated baseline)
├── public/                PWA manifest, icons and service worker
├── scripts/               Icon sources and renderers
├── src/
│   ├── shared/types.ts    Types shared by the Worker and the client
│   ├── worker/
│   │   ├── index.ts       App assembly, fetch and scheduled handlers
│   │   ├── restock.ts     Restock status, interval learning, local-time helpers
│   │   ├── cron.ts        Hourly reminder digest
│   │   ├── activity.ts    Notifications for list adds and purchases
│   │   ├── push.ts        Web Push delivery and dead-subscription pruning
│   │   ├── audit.ts       Audit-log writer
│   │   ├── access.ts      Checks the Cloudflare Access token
│   │   ├── auth.ts        Signed cookie for the picked profile
│   │   └── routes/        auth, items, list, purchases, insights, push, audit
│   └── client/
│       ├── screens/       Today, Shopping list, Inventory, Stats, History, Bills, Settings
│       ├── components/    Sheets, tab bar, jars, offline outbox, banners
│       └── lib/           Money, offline queue and cache, date grouping, formatting
├── test/                  One file per area, each against an isolated D1
└── docs/                  Design rationale, deployment guide, progress log
```

---

## 🔒 Security

| Area | Approach |
|---|---|
| **Sign-in** | **Cloudflare Access** decides who gets in, using a **passkey**. The Worker checks Access's signed token again on every API request and refuses anything without one, so if the Access application is removed by mistake, the app closes instead of opening to everyone. Once in, either person can pick either profile. |
| **Profiles** | Each write names the member who made it, and the server refuses one sent under the wrong profile |
| **Sessions** | An HMAC-signed `HttpOnly` cookie remembers which profile was picked |
| **Data isolation** | Every query is scoped to the household and uses bound parameters |
| **Secrets** | Never committed. `.dev.vars` is git-ignored, and production secrets live in Wrangler's secret store. |

---

## 🛣️ Known limitations and roadmap

- [ ] Edit reminder settings (hour, days, quiet hours, lead time) in the app. They are honoured but can't yet be changed there.
- [ ] Edit categories and aisle order in the app. They are set during setup.
- [ ] Configurable currency. It is fixed to ৳ (BDT).
- [ ] More than one household per deployment

---

## 📚 Documentation

| Document | What's inside |
|---|---|
| [docs/DESIGN.md](docs/DESIGN.md) | The problem, design decisions and rejected alternatives, the restock engine, the money model and the data model |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Step-by-step production setup, installing on phones, checking push, cron and cost |
| [docs/PROGRESS.md](docs/PROGRESS.md) | Development log |
| [AGENTS.md](AGENTS.md) | Conventions, invariants and lessons learned, for contributors and AI agents |

---

## 🙏 Credits and license

Designed and built by **Mahmudul Khan** · [mahmudulkhan.com](https://www.mahmudulkhan.com)

Product icons are from [Fluent Emoji High Contrast](https://github.com/microsoft/fluentui-emoji)
by Microsoft, used under the MIT License.

Released under the [MIT License](LICENSE).

<div align="center">
<sub>Built for the weekly shop, so nobody gets home without the rice.</sub>
</div>
