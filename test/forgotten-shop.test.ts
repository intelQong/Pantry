// "Did you go shopping?": the evening question, and what answering it records.
import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { SELF, env } from "cloudflare:test";
import { runForgottenShopSweep } from "../src/worker/cron";
import type { Env } from "../src/worker/env";
import { describeRequest, type OutboxOp } from "../src/client/lib/outbox";
import { overlayPurchases } from "../src/client/lib/overlay";
import { epochSecondsToDateInput } from "../src/client/lib/utilities";
import { hasForgottenShop, onListBy } from "../src/client/lib/forgottenShop";
import type { ListEntry } from "../src/shared/types";

const DAY = 86400;
const EVENING = Date.UTC(2026, 6, 27, 20) / 1000;
const sweep = (now: number) => runForgottenShopSweep(env as unknown as Env, now);

async function household(entryAge: number | null, quiet: [number, number][] = [[22, 7]]) {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO household (id, name, passcode_hash, created_at) VALUES (?,?,?,0)")
    .bind(id, "Home", "x").run();
  const members: string[] = [];
  for (const [start, end] of quiet) {
    const m = crypto.randomUUID();
    members.push(m);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO member (id, household_id, name, created_at) VALUES (?,?,?,0)").bind(m, id, "P"),
      env.DB.prepare(
        `INSERT INTO member_settings (member_id, notify_days, notify_hour, timezone, lead_days, quiet_start, quiet_end)
         VALUES (?,'6',9,'UTC',2,?,?)`,
      ).bind(m, start, end),
    ]);
  }
  if (entryAge !== null) await pending(id, "Foil", EVENING - entryAge);
  return { id, members };
}
const pending = (householdId: string, name: string, addedAt: number) =>
  env.DB.prepare("INSERT INTO list_entry (id, household_id, custom_name, added_at) VALUES (?,?,?,?)")
    .bind(crypto.randomUUID(), householdId, name, addedAt).run();
const asked = async (memberId: string) =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM notification_log WHERE member_id = ? AND kind = 'forgotten_shop'")
    .bind(memberId).first<{ n: number }>())!.n;

let cookie = "";
const api = (path: string, body?: unknown, method = body ? "POST" : "GET") =>
  SELF.fetch(`https://pantry.test/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: body ? JSON.stringify(body) : undefined,
  });

// Before anything else: setup is refused once any household exists.
beforeAll(async () => {
  await api("/setup", { householdName: "Home", memberNames: ["Sam", "Riley"] });
  const { members } = await (await api("/session")).json<{ members: { id: string }[] }>();
  const res = await api("/profile", { memberId: members[0]!.id });
  expect(res.status).toBe(200);
  cookie = (res.headers.get("Set-Cookie") ?? "").split(";")[0]!;
});

describe("the evening question", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("asks once something has waited four days, not before, and never for an empty list", async () => {
    const waited = await household(4 * DAY);
    const recent = await household(4 * DAY - 60);
    const empty = await household(null);
    await sweep(EVENING);
    expect(await asked(waited.members[0]!)).toBe(1);
    expect(await asked(recent.members[0]!)).toBe(0);
    expect(await asked(empty.members[0]!)).toBe(0);
  });

  it("ignores entries already dealt with", async () => {
    const h = await household(9 * DAY);
    await env.DB.prepare("UPDATE list_entry SET status = 'skipped' WHERE household_id = ?").bind(h.id).run();
    await sweep(EVENING);
    expect(await asked(h.members[0]!)).toBe(0);
  });

  it("asks only at 20:00, and not in quiet hours", async () => {
    const h = await household(9 * DAY, [[22, 7], [19, 7]]);
    await sweep(EVENING - 3600);
    expect(await asked(h.members[0]!)).toBe(0);
    await sweep(EVENING);
    expect(await asked(h.members[0]!)).toBe(1);
    expect(await asked(h.members[1]!)).toBe(0);
  });

  it("asks again only after three days, even when the cron runs a little early", async () => {
    const h = await household(9 * DAY);
    for (const later of [30, 0, DAY, 2 * DAY]) await sweep(EVENING + later);
    expect(await asked(h.members[0]!)).toBe(1);
    await sweep(EVENING + 3 * DAY);
    expect(await asked(h.members[0]!)).toBe(2);
  });

  it("still asks everyone else when one member's settings are broken", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = await household(9 * DAY, [[22, 7], [22, 7]]);
    await env.DB.prepare("UPDATE member_settings SET timezone = 'Nowhere/Bad' WHERE member_id = ?")
      .bind(h.members[0]!).run();
    await sweep(EVENING);
    expect(await asked(h.members[1]!)).toBe(1);
  });
});

describe("answering it", () => {
  type Row = { itemName: string; purchasedAt: number; autoAdded: boolean };

  it("labels the purchase, dates it to the shop, and writes it once", async () => {
    const shop = Math.floor(Date.now() / 1000) - 2 * DAY;
    const add = async (customName: string) =>
      (await (await api("/list", { customName })).json<{ id: string }>()).id;
    const [late, normal] = [await add("Rice"), await add("Milk")];

    const op: OutboxOp = {
      kind: "buy", id: "0b9f3c52-6c0e-4d0a-9a55-1f2e3d4c5b6a", createdAt: shop + 2 * DAY, attempts: 0, entryId: late,
      qty: null, priceTotal: null, purchasedAt: shop, autoAdded: true,
    };
    const req = describeRequest(op);
    expect(req.body).toEqual({ purchaseId: op.id, priceTotal: null, purchasedAt: shop, autoAdded: true });
    await api(req.path, req.body);
    await api(req.path, req.body);
    await api(`/list/${normal}/bought`, { priceTotal: null });

    const rows = await (await api("/purchases")).json<Row[]>();
    const rice = rows.filter((r) => r.itemName === "Rice");
    expect(rice).toHaveLength(1);
    expect(rice[0]).toMatchObject({ purchasedAt: shop, autoAdded: true });
    expect(rows.find((r) => r.itemName === "Milk")!.autoAdded).toBe(false);
  });

  it("shows the label and the date before it has synced", () => {
    const entry = { id: "e1", itemId: null, displayName: "Tea", qty: 2, clientId: null } as ListEntry;
    const op: OutboxOp = {
      kind: "buy", id: "b", createdAt: 9 * DAY, attempts: 0, entryId: "e1",
      qty: null, priceTotal: null, purchasedAt: 7 * DAY, autoAdded: true,
    };
    expect(overlayPurchases([], [op], [entry], [], false)[0]).toMatchObject({ purchasedAt: 7 * DAY, autoAdded: true });
  });
});

describe("what starts ticked", () => {
  it("is everything on the list by the end of that day", () => {
    const at = 1_800_000_000;
    const day = epochSecondsToDateInput(at);
    expect(onListBy({ addedAt: at }, day)).toBe(true);
    expect(onListBy({ addedAt: at - 9 * DAY }, day)).toBe(true);
    expect(onListBy({ addedAt: at + DAY }, day)).toBe(false);
  });

  it("asks on Today under the same four-day rule", () => {
    expect(hasForgottenShop([{ addedAt: 0 }], 4 * DAY)).toBe(true);
    expect(hasForgottenShop([{ addedAt: 1 }], 4 * DAY)).toBe(false);
    expect(hasForgottenShop([], 4 * DAY)).toBe(false);
  });
});
