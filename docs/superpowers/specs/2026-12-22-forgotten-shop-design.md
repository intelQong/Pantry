# "Did you go shopping?"

**Status:** approved and built (2026-12-22).
**Date:** 2026-12-22

## Why

The user shops but often forgets to tick items off. Unticked items stay on the list and
their restock clocks don't move. They asked for forgotten items to be added
automatically, with a label saying so.

## Approaches

1. **Fully automatic when a total is logged.** Least work, but a small trip could clear
   the whole list, and a total says nothing about what was bought.
2. **A ticked list inside Log spend.** Safer, but only helps when a total gets logged. No
   grocery total has been logged since 2026-10-28.
3. **Ask when items have waited too long. Chosen by the user.** Also catches trips that
   were never logged.

## Design (details below are the builder's proposals)

**When it asks.** The oldest pending entry was added 4 or more days ago. Most entries are
ticked off within 4 days; the late batches waited 5 to 25.
- Push at 20:00 in each member's own timezone, never in their quiet hours.
- Repeats at most every 3 days while the list still qualifies.
- Independent of the weekly digest's day and hour. Uses `notification_log` with its own
  kind, claimed before sending, as the digest does.
- Today shows the same question as a card, for phones without notifications. "Not yet"
  hides the card on that phone for 3 days.

**The sheet.** Opened by the push, the card, or a "This was a shopping trip" link in Log
spend, which carries over the amount and date.
- "When did you shop?": Today by default, up to 30 days back (the existing limit).
- Pending entries added on or before that day start ticked; later ones start unticked.
- Optional total.
- One button saves. Unticked entries stay on the list.

**What is saved.**
- Each ticked entry goes through the existing `POST /list/:id/bought`, so buying stays
  idempotent, dated to the chosen day, with no price.
- The total is one "General expense" purchase, so the bill counts it once.
- Everything goes through the outbox, so it works offline.

**The label.** New column `purchase.auto_added` (INTEGER 0/1, default 0), set on the
entries saved from this sheet. Shown as "Automatically added" in purchase history.

## Not doing

- Ticking anything without the user pressing save.
- Splitting the total across items.
- A settings screen for the 4 days, 3 days or 20:00. Add one if the timing annoys.

## Tests

- Asks at 4 days and not before; not twice in 3 days; not in quiet hours; not for an empty
  list; one member's failed push does not stop the other's.
- Saved entries carry the chosen date and the label; a repeat writes nothing; normal
  ticks carry no label; the total is counted once.
- Default ticks follow the chosen day.
