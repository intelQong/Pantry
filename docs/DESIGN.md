# Pantry — design and decisions

## Problem

A two-person household keeps forgetting to restock weekly grocery staples. There is no
system telling them what is running low, no record of how fast things get consumed, and
no shared place to collect "buy this next time" items between shop visits.

Constraints from the user: one iPhone, one Android, **no native apps**, must actively
notify rather than wait to be opened, must track consumption, optional per-item price
recording, and customizable throughout.

## Decisions

| Question | Decision | Why |
|---|---|---|
| Notifications | **Web Push only** | User chose it over Telegram/email. Both phones install the PWA to the Home Screen once — required on iOS 16.4+. |
| Restock logic | **Interval + auto-learn** | Seeded by a rough guess, corrected from real purchase history. Gets better the longer it's used, with no maintenance. |
| Hosting | **Cloudflare Workers + D1** | Free tier covers two users many times over, HTTPS out of the box (push needs it), Cron Triggers for the sweep, no server to maintain. |
| Sign-in | **Cloudflare Access with passkeys, then profile pick** | Replaced a shared household passcode in December 2026. The allowed emails live on the "Pantry" application in Zero Trust, not in this repo. Access sessions last at most a month. |
| Customization | All four areas | Per-item settings, per-person notification rules, custom categories/aisle order, theme & appearance. |
| Currency | `BDT` default, changeable | Stored as integer minor units (poisha). |

### Rejected

- **Firebase/FCM** — the send side still requires signing an RS256 service-account JWT
  in the Worker, so it removes no crypto while adding ~100KB of SDK and a Google
  dependency the "Web Push only" decision was meant to avoid.
- **Magic-link email** — blocked on not owning a domain.
- **Durable Objects / real-time sync** — two people do not need it; refetch-on-focus is
  enough.
- Barcode scanning, receipt OCR, price comparison, meal planning, multi-household.
  All out of scope.

## The core loop

Ticking an item off the shop list is the only data entry:

```
tick on the shop list
  → purchase row written (qty, optional price, who bought it)
  → item.last_purchased_at updated
  → restock interval relearned from history
  → status recomputed → next push scheduled
  → spend + consumption stats read the same purchase rows
```

There is no separate consumption-logging step, because that is a chore people abandon.

## Money: one grocery bill a month, bills kept apart

Everything that isn't a utility is groceries, including spend logged without a name
("General expense"). A month's groceries form one bill that is settled the following
month, like a credit-card statement: October's shopping is paid in November. That
bill is the number the household plans around.

Utilities (gas, electricity, wifi) are paid up front, when they are bought. Adding
them in would overstate the bill, so they are kept out of every spend figure: Stats,
History and the grocery bill. They appear only on the Bills screen, beside the grocery
bill and never inside it. The split is made in one place on each side: `NOT_A_BILL`
in `src/worker/routes/insights.ts`, and `groupMonthlyBills` in
`src/client/lib/utilities.ts`.

## The restock engine (`src/worker/restock.ts`)

**Status**, where `daysSince = floor((now - reference) / 86400)`:

- `overdue` — `daysSince >= interval * 1.5`
- `due` — `daysSince >= interval`
- `due_soon` — `daysSince >= interval - leadDays`
- `ok` — otherwise

`reference = last_purchased_at ?? created_at`. **The `created_at` fallback is
deliberate**: without it, a freshly set-up pantry shows every staple as due on day one,
which teaches the user to ignore the notification on the very first day.

**Learning.** After each purchase, take the **median** gap between consecutive
purchases (needs ≥3 purchases), round, clamp to `[1, 365]`, and adopt it **only if it
differs from the current interval by more than 20%**.

- *Median, not mean* — one bulk buy before guests, or one skipped trip during a holiday,
  produces a single wild gap. A mean chases it; the median shrugs it off.
- *The 20% guard* — a household's real rhythm is noisy. Without the guard the interval
  churns by a day or two after almost every shop, making it meaningless as a signal.
- *`interval_locked`* — the per-item escape hatch. The engine must never overwrite it.

**Notification sweep** (`src/worker/cron.ts`) runs hourly, but each member is notified
at most once per local day: only at their `notify_hour`, only on their `notify_days`,
never during quiet hours, deduped via `notification_log` on `(member, kind, local_date)`.

Local time comes from `Intl.DateTimeFormat` + `formatToParts`, never manual UTC-offset
arithmetic, which breaks twice a year on DST.

The digest excludes anything already on the pending list — nagging about something
already handled is how you train someone to ignore notifications.

## Screens

- **Today** — what's due, grouped by urgency; one tap adds to the shop list.
- **A day's total** — a spend logged without an item covers everything bought that day with
  no price of its own: shown under it in History, tagged "In day's total" elsewhere. Worked
  out when shown (`coveredByTotal`), never stored, so the money is counted once.
- **Add several days** (from Log spend) — a month as a list of days with an amount beside each,
  for copying totals out of a notebook. Shows what is already logged and the month's running
  total, and keeps the draft on the phone until saved. Purchases can be dated up to 90 days back.
- **Repeats** — the same amount on the same day asks first, wherever a spend is logged. A shop's
  total is also checked three days either side; a bill only against itself.
- **Shopping list** — one shared screen for planning and shopping, in aisle order. Ticking an item
  buys it; the row stays put, struck through, with an optional price, and ticking again
  undoes it. "Done shopping" asks for the trip's total and logs only the part the item
  prices have not. The screen stays awake once something is ticked. (There was a separate
  Shop Mode until December 2026; having to enter it was one more thing to forget.)
- **Pantry** — all items, editable.
- **Insights** — consumption rhythm, monthly spend, spend by category, price trend.
- **Settings** — profile, notification rules, categories/aisle order, appearance.

Load the `frontend-design` skill before building UI, and `dataviz` before charts.

## Data model

See `migrations/0001_init.sql` — it is authoritative and commented. Tables:
`household`, `member`, `category`, `item`, `purchase`, `list_entry`,
`push_subscription`, `member_settings`, `household_settings`, `notification_log`.

Notable: `item.last_purchased_at` is denormalised from the newest purchase so the hourly
cron does one indexed scan rather than a per-item aggregate. `list_entry` has a CHECK
enforcing exactly one of `item_id`/`custom_name`, and a partial unique index so an item
can sit on the pending list only once — but can rejoin it once bought.
