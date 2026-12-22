import { createMiddleware } from "hono/factory";
import type { AppEnv } from "./env";
import { passedAccess } from "./access";
import { readSessionCookie, sessionExpiry, verifySession } from "./auth";

/**
 * Refuses anyone Access has not signed in, then attaches the session. The cookie
 * only remembers which profile this device picked; without one the device is in,
 * with nobody chosen yet.
 */
export const loadSession = createMiddleware<AppEnv>(async (c, next) => {
  if (!(await passedAccess(c.req.raw, c.env))) {
    return c.json({ error: "unauthenticated", message: "Sign in again." }, 401);
  }

  const token = readSessionCookie(c.req.header("Cookie") ?? null);
  const payload = token ? await verifySession(token, c.env.SESSION_SECRET) : null;
  if (payload) {
    c.set("session", payload);
  } else {
    // `session` stays unset only before setup, when there is no household.
    const household = await c.env.DB.prepare("SELECT id FROM household LIMIT 1").first<{ id: string }>();
    if (household) c.set("session", { householdId: household.id, memberId: null, exp: sessionExpiry() });
  }

  // The app says who it believes is acting. Just after a profile switch, or with
  // a second tab open, that can differ from the cookie, and the write would be
  // credited to the wrong person. 403 because the outbox holds on to those.
  const expected = c.req.header("X-Member");
  if (expected && c.get("session") && c.get("session").memberId !== expected) {
    return c.json({ error: "wrong_member", message: "The profile was just switched. Try again." }, 403);
  }
  await next();
});

/** Gate for routes that need a logged-in device. */
export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get("session")) {
    return c.json({ error: "unauthenticated", message: "Set up your household first." }, 401);
  }
  await next();
});

/**
 * Gate for routes that also need to know *which person* is acting -- anything
 * that writes attribution (added_by, bought_by) or reads per-member settings.
 */
export const requireMember = createMiddleware<AppEnv>(async (c, next) => {
  const session = c.get("session");
  if (!session) {
    return c.json({ error: "unauthenticated", message: "Set up your household first." }, 401);
  }
  if (!session.memberId) {
    return c.json({ error: "no_profile", message: "Choose who you are first." }, 403);
  }
  await next();
});
