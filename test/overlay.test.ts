// What a screen shows offline: the last server copy with the queue replayed on it.
import { describe, it, expect } from "vitest";
import { countToBuy, overlayItems, overlayList, overlayPurchases } from "../src/client/lib/overlay";
import type { OutboxOp } from "../src/client/lib/outbox";
import type { ItemWithStatus, ListEntry, PurchaseWithItem } from "../src/shared/types";

const NOW = 1_800_000_000;
const DAY = 86400;
const base = { createdAt: NOW, attempts: 0 };
const call = (method: "POST" | "PATCH" | "DELETE", path: string, body = {}): OutboxOp =>
  ({ kind: "call", id: method + path, ...base, method, path, body });

const milk: ItemWithStatus = {
  id: "milk", name: "Milk", categoryId: null, unit: "litre", defaultQty: 1, brand: null, notes: null,
  isStaple: true, defaultPrice: null, restockIntervalDays: 4, intervalLocked: false,
  lastPurchasedAt: NOW - 5 * DAY, archived: false, isUtility: false,
  status: "due", daysSince: 5, daysUntilDue: -1, onList: true,
};
const gas = { ...milk, id: "gas", name: "Gas", isUtility: true };
const entry: ListEntry = {
  id: "e1", itemId: "milk", customName: null, displayName: "Milk", categoryId: null, qty: 2, unit: "litre",
  note: null, addedBy: null, addedAt: 0, status: "pending", clientId: null,
};
const past: PurchaseWithItem = {
  id: "p1", itemId: "milk", itemName: "Milk", purchasedAt: NOW - 5 * DAY, qty: 1, unit: "litre",
  priceTotal: 9000, boughtBy: null, note: null, autoAdded: false,
};
const items = (queue: OutboxOp[], stale = false) => overlayItems([milk], queue, [entry], null, NOW, stale);

describe("overlay", () => {
  it("shows an item added and hides one deleted", () => {
    const out = items([call("POST", "/items", { id: "new", name: "Tea" }), call("DELETE", "/items/milk")]);
    expect(out.map((i) => i.name)).toEqual(["Tea"]);
  });

  it("removes and re-quantifies list rows", () => {
    expect(overlayList([entry], [call("DELETE", "/list/e1")])).toEqual([]);
    expect(overlayList([entry], [call("PATCH", "/list/e1", { qty: 5 })])[0]!.qty).toBe(5);
  });

  it("counts what is left to buy, including adds not sent yet", () => {
    const add = (id: string): OutboxOp => ({ kind: "add", id, ...base, itemId: null, customName: id, qty: null });
    const count = (list: ListEntry[], queue: OutboxOp[]) => countToBuy(overlayList(list, queue), queue);
    expect(count([entry], [])).toBe(1);
    expect(count([entry], [add("a"), add("b")])).toBe(3);
    // Sent, but the queue has not been cleared yet: one row, not two.
    expect(count([{ ...entry, clientId: "a" }], [add("a")])).toBe(1);
    expect(count([entry], [add("a"), call("DELETE", "/list/a")])).toBe(1);
    expect(count([entry], [{ kind: "skip", id: "s", ...base, entryId: "e1" }])).toBe(0);
  });

  it("counts a buy: off the list, restocked, and in the spending", () => {
    const queue: OutboxOp[] = [{ kind: "buy", id: "b", ...base, entryId: "e1", qty: null, priceTotal: 18000 }];
    expect(overlayList([entry], queue)).toEqual([]);
    expect(items(queue)[0]).toMatchObject({ status: "ok", daysSince: 0, onList: false });
    expect(overlayPurchases([past], queue, [entry], items(queue), false)[0]).toMatchObject({
      itemId: "milk", qty: 2, unit: "litre", priceTotal: 18000,
    });
  });

  it("keeps a bill payment out of grocery purchases", () => {
    const queue = [call("POST", "/purchases", { id: "x", itemId: "gas", purchasedAt: NOW, qty: 1 })];
    expect(overlayPurchases([], queue, [], [milk, gas], false)).toEqual([]);
    expect(overlayPurchases([], queue, [], [milk, gas], true)).toHaveLength(1);
  });

  it("does not double a spend the server already has", () => {
    const queue = [call("POST", "/purchases", { id: "p1", itemId: "milk", purchasedAt: NOW, qty: 1 })];
    expect(overlayPurchases([past], queue, [], [milk], false)).toHaveLength(1);
  });

  it("recounts the days on a copy saved a while ago", () => {
    const saved = { ...milk, status: "ok" as const, daysSince: 0, daysUntilDue: 4 };
    expect(overlayItems([saved], [], [], null, NOW, true)[0]).toMatchObject({ daysSince: 5, daysUntilDue: -1 });
  });
});
