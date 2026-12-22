/**
 * What the pantry looks like once everything still in the outbox has landed.
 *
 * Offline, a screen draws the last copy the server sent. On its own that would
 * undo your work in front of you: delete an item, reopen the screen, and it is
 * back until the phone finds signal. So the queue is replayed over the copy on
 * every read, and what you see is always the server's data plus your changes.
 *
 * Pure, so it can be tested without a browser. Nothing here is saved.
 */

import type { ItemWithStatus, ListEntry, PurchaseWithItem } from "@shared/types";
import { computeStatus } from "../../worker/restock";
import type { OutboxOp } from "./outbox";

type Call = Extract<OutboxOp, { kind: "call" }>;

/** The id in `/items/abc`, or null when the call is for something else. */
function target(op: OutboxOp, method: Call["method"], collection: string): string | null {
  if (op.kind !== "call" || op.method !== method) return null;
  const [, name, id, rest] = op.path.split("/");
  return name === collection && id && !rest ? id : null;
}

const isPost = (op: OutboxOp, path: string): op is Call =>
  op.kind === "call" && op.method === "POST" && op.path === path;

const is = (entry: ListEntry, id: string) => entry.id === id || entry.clientId === id;

export function overlayList(list: ListEntry[], queue: OutboxOp[]): ListEntry[] {
  let out = list;
  for (const op of queue) {
    if (op.kind === "buy" || op.kind === "skip") {
      out = out.filter((e) => !is(e, op.entryId));
      continue;
    }
    const removed = target(op, "DELETE", "list");
    if (removed) out = out.filter((e) => !is(e, removed));

    const deletedItem = target(op, "DELETE", "items");
    if (deletedItem) out = out.filter((e) => e.itemId !== deletedItem);

    const edited = target(op, "PATCH", "list");
    if (edited) out = out.map((e) => (is(e, edited) ? { ...e, ...(op as Call).body } : e));
  }
  return out;
}

/** How many things are left to buy, counting adds not sent yet. `list` must already be overlaid. */
export function countToBuy(list: ListEntry[], queue: OutboxOp[]): number {
  const known = new Set(list.flatMap((e) => [e.id, e.clientId]));
  const unsent = queue.filter((op) => op.kind === "add" && !known.has(op.id));
  const gone = (id: string) =>
    queue.some((op) => ((op.kind === "buy" || op.kind === "skip") && op.entryId === id) || target(op, "DELETE", "list") === id);
  return list.length + unsent.filter((op) => !gone(op.id)).length;
}

/** Purchases the queue will create: spends logged, and list entries ticked off. */
function pendingPurchases(
  queue: OutboxOp[],
  list: ListEntry[],
  items: ItemWithStatus[],
): PurchaseWithItem[] {
  const out: PurchaseWithItem[] = [];
  const push = (
    id: string,
    itemId: string | null,
    name: string | null,
    rest: { purchasedAt: number; qty?: number | null; unit?: string; priceTotal?: number | null; note?: string | null; autoAdded?: boolean },
  ) => {
    const item = itemId
      ? items.find((i) => i.id === itemId)
      : items.find((i) => i.name.toLowerCase() === (name ?? "General expense").toLowerCase());
    out.push({
      id,
      // Something bought for the first time has no item until it syncs.
      itemId: item?.id ?? itemId ?? id,
      itemName: item?.name ?? name ?? "General expense",
      purchasedAt: rest.purchasedAt,
      qty: rest.qty ?? item?.defaultQty ?? 1,
      unit: rest.unit ?? item?.unit ?? "pcs",
      priceTotal: rest.priceTotal ?? null,
      boughtBy: null,
      note: rest.note ?? null,
      autoAdded: rest.autoAdded ?? false,
    });
  };

  for (const op of queue) {
    if (isPost(op, "/purchases")) {
      const b = op.body as { id: string; itemId?: string; itemName?: string } & Parameters<typeof push>[3];
      push(b.id, b.itemId ?? null, b.itemName ?? null, { ...b, purchasedAt: b.purchasedAt ?? op.createdAt });
    } else if (op.kind === "buy") {
      const entry = list.find((e) => is(e, op.entryId));
      const add = queue.find((o) => o.kind === "add" && o.id === op.entryId);
      const added = add?.kind === "add" ? add : null;
      if (!entry && !added) continue;
      push(op.id, entry?.itemId ?? added?.itemId ?? null, entry?.displayName ?? added?.customName ?? null, {
        purchasedAt: op.purchasedAt ?? op.createdAt,
        autoAdded: op.autoAdded,
        qty: op.qty ?? entry?.qty,
        priceTotal: op.priceTotal,
      });
    }
  }
  return out;
}

/** Recounts the days, which a stored copy gets wrong as soon as midnight passes. */
function restamp(item: ItemWithStatus, now: number): ItemWithStatus {
  if (item.lastPurchasedAt === null) return item;
  const s = computeStatus(
    { last_purchased_at: item.lastPurchasedAt, created_at: 0, restock_interval_days: item.restockIntervalDays },
    2,
    now,
  );
  return item.isStaple
    ? { ...item, status: s.status, daysSince: s.daysSince, daysUntilDue: s.daysUntilDue }
    : { ...item, status: "ok", daysSince: s.daysSince, daysUntilDue: null };
}

export function overlayItems(
  items: ItemWithStatus[],
  queue: OutboxOp[],
  list: ListEntry[],
  utilitiesId: string | null,
  now: number,
  stale: boolean,
): ItemWithStatus[] {
  let out = stale ? items.map((i) => restamp(i, now)) : items;
  if (queue.length === 0) return out;

  const setOnList = (itemId: string | null | undefined, onList: boolean) => {
    if (itemId) out = out.map((i) => (i.id === itemId ? { ...i, onList } : i));
  };

  for (const op of queue) {
    if (isPost(op, "/items")) {
      const b = op.body as Partial<ItemWithStatus> & { id: string; name: string };
      if (out.some((i) => i.id === b.id)) continue;
      const interval = b.restockIntervalDays ?? 7;
      out = [
        ...out,
        {
          categoryId: null, unit: "pcs", defaultQty: 1, brand: null, notes: null, isStaple: true,
          defaultPrice: null, intervalLocked: false, lastPurchasedAt: null, archived: false,
          status: "ok", daysSince: null, onList: false,
          ...b,
          restockIntervalDays: interval,
          daysUntilDue: b.isStaple === false ? null : interval,
          isUtility: !!b.categoryId && b.categoryId === utilitiesId,
        },
      ];
    } else if (op.kind === "add") {
      setOnList(op.itemId, true);
    } else if (op.kind === "buy" || op.kind === "skip") {
      setOnList(list.find((e) => is(e, op.entryId))?.itemId, false);
    } else {
      const unlisted = target(op, "DELETE", "list");
      if (unlisted) setOnList(list.find((e) => is(e, unlisted))?.itemId, false);

      const deleted = target(op, "DELETE", "items");
      if (deleted) out = out.filter((i) => i.id !== deleted);

      const edited = target(op, "PATCH", "items");
      if (edited) out = out.map((i) => (i.id === edited ? restamp({ ...i, ...(op as Call).body }, now) : i));
    }
  }

  for (const p of pendingPurchases(queue, list, out)) {
    out = out.map((i) =>
      i.id === p.itemId
        ? restamp({ ...i, lastPurchasedAt: Math.max(i.lastPurchasedAt ?? 0, p.purchasedAt) }, now)
        : i,
    );
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Newest first, like the API. `items` must already be overlaid. */
export function overlayPurchases(
  purchases: PurchaseWithItem[],
  queue: OutboxOp[],
  list: ListEntry[],
  items: ItemWithStatus[],
  includeUtilities: boolean,
): PurchaseWithItem[] {
  if (queue.length === 0) return purchases;
  const known = new Set(purchases.map((p) => p.id));
  const utilities = new Set(items.filter((i) => i.isUtility).map((i) => i.id));
  let out = [
    ...purchases,
    ...pendingPurchases(queue, list, items).filter(
      (p) => !known.has(p.id) && (includeUtilities || !utilities.has(p.itemId)),
    ),
  ];

  for (const op of queue) {
    const deleted = target(op, "DELETE", "purchases");
    if (deleted) out = out.filter((p) => p.id !== deleted);

    const deletedItem = target(op, "DELETE", "items");
    if (deletedItem) out = out.filter((p) => p.itemId !== deletedItem);

    if (op.kind === "call" && op.method === "PATCH" && op.path === "/purchases") {
      const updates = new Map((op.body.updates as Array<{ id: string }>).map((u) => [u.id, u]));
      out = out.map((p) => ({ ...p, ...updates.get(p.id) }));
    }
  }
  return out.sort((a, b) => b.purchasedAt - a.purchasedAt);
}
