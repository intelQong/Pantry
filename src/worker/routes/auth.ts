import { Hono } from "hono";
import type { AppEnv } from "../env";
import { nowSeconds, isSecureRequest } from "../env";
import {
  signSession,
  sessionExpiry,
  buildSessionCookie,
  clearSessionCookie,
} from "../auth";
import { requireSession } from "../middleware";

/** Categories every new household starts with; reorderable in Settings. */
const DEFAULT_CATEGORIES: Array<[string, string]> = [
  ["Produce", "#22c55e"],
  ["Dairy & Eggs", "#38bdf8"],
  ["Meat & Fish", "#f43f5e"],
  ["Grains & Staples", "#f59e0b"],
  ["Spices & Condiments", "#a855f7"],
  ["Snacks & Drinks", "#ec4899"],
  ["Household & Cleaning", "#64748b"],
  ["Personal Care", "#14b8a6"],
  ["Utilities", "#0ea5e9"],
];

/**
 * Gas, electricity and wifi seeded into the Utilities category for every new
 * household -- mirrors migrations/0008_utilities.sql, which backfills the
 * same three items for households that already existed. Wifi is locked
 * because it is a fixed 30-day billing cycle; electricity learns. Gas is not
 * a staple at all (0012): a cylinder runs until it runs out, so it never goes
 * due -- Bills just shows how long ago it was bought.
 */
const UTILITY_ITEMS: Array<[name: string, unit: string, locked: boolean, staple: boolean]> = [
  ["Gas Cylinder", "cylinder", false, false],
  ["Electricity Recharge", "recharge", false, true],
  ["Wifi Bill", "month", true, true],
];

const auth = new Hono<AppEnv>();

/** Who am I? Drives the client's boot sequence: setup -> login -> pick profile. */
auth.get("/session", async (c) => {
  const household = await c.env.DB.prepare("SELECT id, name FROM household LIMIT 1").first<{
    id: string;
    name: string;
  }>();

  if (!household) return c.json({ needsSetup: true, authenticated: false });

  const members = await c.env.DB.prepare(
    `SELECT id, name, accent_color, is_admin
       FROM member WHERE household_id = ? ORDER BY created_at`,
  )
    .bind(household.id)
    .all<{
      id: string;
      name: string;
      accent_color: string;
      is_admin: number;
    }>();

  const memberList = members.results.map((m) => ({
    id: m.id,
    name: m.name,
    accentColor: m.accent_color,
    isAdmin: m.is_admin === 1,
  }));

  const session = c.get("session");
  if (!session) {
    return c.json({
      needsSetup: false,
      authenticated: false,
      householdName: household.name,
      members: memberList,
    });
  }

  return c.json({
    needsSetup: false,
    authenticated: true,
    householdName: household.name,
    householdId: household.id,
    memberId: session.memberId,
    members: memberList,
  });
});

/** First-run only. Creates the household, its members, and default categories. */
auth.post("/setup", async (c) => {
  const existing = await c.env.DB.prepare("SELECT id FROM household LIMIT 1").first();
  if (existing) {
    return c.json({ error: "already_setup", message: "This household already exists." }, 409);
  }

  const body = await c.req.json<{
    householdName?: string;
    memberNames?: string[];
  }>();

  const householdName = body.householdName?.trim() || "Home";
  const memberNames = (body.memberNames ?? []).map((n) => n.trim()).filter(Boolean);

  if (memberNames.length < 1) {
    return c.json({ error: "no_members", message: "Add at least one person." }, 400);
  }

  const now = nowSeconds();
  const householdId = crypto.randomUUID();

  const statements: D1PreparedStatement[] = [
    // passcode_hash is left over from before Access, and NOT NULL. Nothing reads it.
    c.env.DB.prepare("INSERT INTO household (id, name, passcode_hash, created_at) VALUES (?,?,?,?)")
      .bind(householdId, householdName, "", now),
    c.env.DB.prepare("INSERT INTO household_settings (household_id) VALUES (?)").bind(householdId),
  ];

  // Clay, rose, teal, amber -- drawn from the same warm family as the app's accent.
  const accents = ["#d97757", "#c2557a", "#3f9e8c", "#d19a3e"];

  // The first person named owns the household.
  for (const [i, name] of memberNames.entries()) {
    const memberId = crypto.randomUUID();
    const isAdmin = i === 0;
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO member (id, household_id, name, accent_color, is_admin, created_at)
         VALUES (?,?,?,?,?,?)`,
      ).bind(
        memberId,
        householdId,
        name,
        accents[i % accents.length]!,
        isAdmin ? 1 : 0,
        now,
      ),
      c.env.DB.prepare("INSERT INTO member_settings (member_id) VALUES (?)").bind(memberId),
    );
  }

  for (const [i, [name, color]] of DEFAULT_CATEGORIES.entries()) {
    const categoryId = crypto.randomUUID();
    statements.push(
      c.env.DB.prepare(
        "INSERT INTO category (id, household_id, name, color, sort_order) VALUES (?,?,?,?,?)",
      ).bind(categoryId, householdId, name, color, i),
    );

    if (name === "Utilities") {
      for (const [itemName, unit, locked, staple] of UTILITY_ITEMS) {
        statements.push(
          c.env.DB.prepare(
            `INSERT INTO item (
               id, household_id, name, category_id, unit, default_qty,
               is_staple, restock_interval_days, interval_locked, archived, created_at
             ) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          ).bind(
            crypto.randomUUID(),
            householdId,
            itemName,
            categoryId,
            unit,
            1,
            staple ? 1 : 0,
            30,
            locked ? 1 : 0,
            0,
            now,
          ),
        );
      }
    }
  }

  await c.env.DB.batch(statements);

  return c.json({ ok: true, householdId }, 201);
});

/**
 * Where the app sends someone whose sign-in has run out. A page load, unlike a
 * fetch, can be taken through the Access login; by the time it reaches here they
 * are in. Under /api/ so the service worker never answers it from its cache.
 */
auth.get("/login", (c) => c.redirect("/"));

/** Records which member is holding this device. Re-signs the cookie. */
auth.post("/profile", requireSession, async (c) => {
  const session = c.get("session");
  const { memberId } = await c.req.json<{ memberId?: string }>();

  const member = await c.env.DB.prepare(
    "SELECT id FROM member WHERE id = ? AND household_id = ?",
  )
    .bind(memberId ?? "", session.householdId)
    .first<{ id: string }>();

  if (!member) {
    return c.json({ error: "unknown_member", message: "That person isn't in this household." }, 404);
  }

  const token = await signSession(
    { householdId: session.householdId, memberId: memberId!, exp: sessionExpiry() },
    c.env.SESSION_SECRET,
  );
  c.header("Set-Cookie", buildSessionCookie(token, isSecureRequest(c.req.raw)));

  return c.json({ ok: true });
});

auth.post("/logout", (c) => {
  c.header("Set-Cookie", clearSessionCookie(isSecureRequest(c.req.raw)));
  return c.json({ ok: true });
});

export default auth;
