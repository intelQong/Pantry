import type {
  Member,
  Category,
  ItemWithStatus,
  ListEntry,
  Purchase,
  PurchaseWithItem,
  ApiError,
  InsightsResponse,
  AuditLogEntry,
} from "@shared/types";

import { readSnapshot, writeSnapshot, isOffline } from "./lib/cache";
import { loadQueue } from "./lib/outbox";
import { overlayItems, overlayList, overlayPurchases } from "./lib/overlay";
import { byUrgency } from "../worker/restock";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

class ApiRequestError extends Error {
  constructor(
    public status: number,
    public body: ApiError,
  ) {
    super(body.message);
    this.name = "ApiRequestError";
  }
}

function options(body?: unknown): RequestInit {
  return {
    method: "GET",
    credentials: "same-origin",
    redirect: "manual",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  };
}

/**
 * How long to wait before calling it no signal. One bar of shop reception
 * leaves a request hanging for minutes, which is worse than failing: the
 * snapshot is right there.
 */
const TIMEOUT_MS = 10_000;

let reachable = true;

/** Tells the outbox whether the server answered; navigator.onLine only knows about the radio. */
function reached(ok: boolean) {
  if (ok === reachable) return;
  reachable = ok;
  window.dispatchEvent(new CustomEvent("pantry:network", { detail: ok }));
}

/** A GET that falls back to the last copy of the same path when there is no network. */
async function read<T>(path: string): Promise<{ value: T; stale: boolean }> {
  try {
    const value = await request<T>("GET", path);
    writeSnapshot(path, value);
    reached(true);
    return { value, stale: false };
  } catch (err) {
    // An error *from* the server is not an outage. Showing the old copy there
    // would pass a stale list off as a live one.
    if (!isOffline(err)) {
      reached(true);
      throw err;
    }
    reached(false);
    const saved = readSnapshot<T>(path);
    if (!saved) throw err;
    return { value: saved.value, stale: true };
  }
}

/** The stored copy of a path, for joining one read against another. */
const saved = <T>(path: string): T[] => readSnapshot<T[]>(path)?.value ?? [];

type Writer = (method: "POST" | "PATCH" | "DELETE", path: string, body: Record<string, unknown>) => Promise<void>;

let write: Writer = async (method, path, body) => {
  await request(method, path, body);
};

/** Set by OutboxProvider, so every write below can be queued when it cannot be sent. */
export const setWriter = (writer: Writer) => {
  write = writer;
};

/**
 * An expired sign-in comes back as a redirect to Cloudflare's login page. Followed
 * from a fetch it fails exactly like having no signal, so the app would say
 * "offline" for ever. Not followed, it can be told apart.
 */
function signedOut(res: Response): boolean {
  const out = res.type === "opaqueredirect" || res.status === 401;
  // App shows the sign-in screen, whichever request found out.
  if (out) window.dispatchEvent(new Event("pantry:signed-out"));
  return out;
}
const SIGNED_OUT: ApiError = { error: "unauthenticated", message: "Sign in again." };

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...options(body),
    method,
    signal: method === "GET" ? AbortSignal.timeout(TIMEOUT_MS) : undefined,
  });
  if (signedOut(res)) throw new ApiRequestError(401, SIGNED_OUT);
  const data = await res.json();
  if (!res.ok) throw new ApiRequestError(res.status, data as ApiError);
  return data as T;
}

export interface RawResult {
  /** The HTTP status, or null when the request never reached a server at all. */
  status: number | null;
  body: unknown;
}

/**
 * Like `request`, but reports the outcome instead of throwing.
 *
 * The offline queue has to tell "the server rejected this" from "there was no
 * server", because the first means drop the operation and the second means keep
 * it and try again later. A thrown error flattens that distinction at exactly
 * the moment it matters, so the queue sends through this instead.
 */
export async function rawRequest(
  method: string,
  path: string,
  body?: unknown,
  /** Who this is for; the server refuses it if someone else is signed in. */
  memberId?: string,
): Promise<RawResult> {
  let res: Response;
  try {
    // Safe to give up on a write: everything sent this way can be repeated.
    const init = options(body);
    res = await fetch(`/api${path}`, {
      ...init,
      headers: { ...init.headers, ...(memberId ? { "X-Member": memberId } : {}) },
      method,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    reached(true);
  } catch {
    reached(false);
    return { status: null, body: null };
  }

  if (signedOut(res)) return { status: 401, body: SIGNED_OUT };

  // A 204, or an error page from something in front of the Worker, is not JSON.
  // The status is what the queue acts on, so a missing body is not a failure.
  let parsed: unknown = null;
  try {
    parsed = await res.json();
  } catch {
    parsed = null;
  }

  return { status: res.status, body: parsed };
}

/* ------------------------------------------------------------------ */
/* Session / Auth                                                      */
/* ------------------------------------------------------------------ */

export interface SessionResponse {
  needsSetup: boolean;
  authenticated: boolean;
  householdName?: string;
  householdId?: string;
  memberId?: string | null;
  members?: Member[];
}

export const getSession = () => request<SessionResponse>("GET", "/session");

export const setup = (householdName: string, memberNames: string[]) =>
  request<{ ok: true; householdId: string }>("POST", "/setup", { householdName, memberNames });

/** Leaves the app for the sign-in page, which brings them back. */
export const signIn = () => window.location.assign("/api/login");

/** Ends the Cloudflare sign-in as well; without that, signing back in would ask for nothing. */
export const signOut = () =>
  window.location.assign(
    `/cdn-cgi/access/logout?returnTo=${encodeURIComponent(window.location.origin)}`,
  );

export const pickProfile = (memberId: string) =>
  request<{ ok: true }>("POST", "/profile", { memberId });

/** Clears which profile this device picked. */
export const forgetProfile = () => request<{ ok: true }>("POST", "/logout");

export const getInsights = () => read<InsightsResponse>("/insights").then((r) => r.value);

export const logout = () => request<{ ok: true }>("POST", "/logout");

/* ------------------------------------------------------------------ */
/* Items                                                               */
/* ------------------------------------------------------------------ */

export const getItems = async () => {
  const { value, stale } = await read<ItemWithStatus[]>("/items");
  const utilities = saved<Category>("/categories").find((c) => c.name === "Utilities")?.id ?? null;
  return overlayItems(value, loadQueue(), saved("/list"), utilities, Math.floor(Date.now() / 1000), stale);
};

/** The staples on Today: the same rows GET /today returns, without asking twice. */
/** What every "tracked", "stocked" and "running low" figure counts: things with a due date that are not bills. */
export const isTracked = (i: ItemWithStatus) => i.isStaple && !i.isUtility;

export const todayFrom = (items: ItemWithStatus[]) =>
  items.filter(isTracked).sort(byUrgency);

export const getCategories = () => read<Category[]>("/categories").then((r) => r.value);

export const createItem = (data: {
  name: string;
  categoryId?: string | null;
  unit?: string;
  defaultQty?: number;
  brand?: string | null;
  notes?: string | null;
  isStaple?: boolean;
  defaultPrice?: number | null;
  restockIntervalDays?: number;
  intervalLocked?: boolean;
}) => write("POST", "/items", { id: crypto.randomUUID(), ...data });

export const updateItem = (id: string, data: Partial<{
  name: string;
  categoryId: string | null;
  unit: string;
  defaultQty: number;
  brand: string | null;
  notes: string | null;
  isStaple: boolean;
  defaultPrice: number | null;
  restockIntervalDays: number;
  intervalLocked: boolean;
}>) => write("PATCH", `/items/${id}`, data);

export const deleteItem = (id: string) => write("DELETE", `/items/${id}`, {});

/* ------------------------------------------------------------------ */
/* List                                                                */
/* ------------------------------------------------------------------ */

export const getList = () => read<ListEntry[]>("/list").then((r) => overlayList(r.value, loadQueue()));

export const updateListEntry = (id: string, data: { qty?: number | null; note?: string | null }) =>
  write("PATCH", `/list/${id}`, data);

export const deleteListEntry = async (id: string) => {
  await write("DELETE", `/list/${id}`, {});
  // Sent straight away when online, so the outbox never announces it.
  window.dispatchEvent(new Event("pantry:list-changed"));
};

/* ------------------------------------------------------------------ */
/* Purchases                                                           */
/* ------------------------------------------------------------------ */

export const addPurchase = (data: {
  /** Pass one to make a retry harmless. */
  id?: string;
  itemId?: string;
  itemName?: string;
  /** Epoch seconds. Clamped to never future, never more than BACKDATE_DAYS back. */
  purchasedAt?: number;
  qty?: number;
  unit?: string;
  priceTotal?: number | null;
  note?: string | null;
}) => write("POST", "/purchases", { id: crypto.randomUUID(), ...data });

export const getItemPurchases = async (itemId: string): Promise<Purchase[]> => {
  if (loadQueue().length === 0) {
    try {
      return await request<Purchase[]>("GET", `/items/${itemId}/purchases`);
    } catch (err) {
      if (!isOffline(err)) throw err;
    }
  }
  return (await getPurchases({ all: true })).filter((p) => p.itemId === itemId);
};

/** Everything the household has bought, newest first. Pass { all: true } to include utilities. */
export const getPurchases = async (options?: { all?: boolean }) => {
  const { value } = await read<PurchaseWithItem[]>(`/purchases${options?.all ? "?all=1" : ""}`);
  const queue = loadQueue();
  if (queue.length === 0) return value;
  const list = saved<ListEntry>("/list");
  const items = overlayItems(saved("/items"), queue, list, null, Math.floor(Date.now() / 1000), true);
  return overlayPurchases(value, queue, list, items, options?.all ?? false);
};

/** Fetches what every screen needs, so each one opens offline even if never visited. */
export const warmCache = () =>
  Promise.allSettled([
    getItems(), getList(), getInsights(), getPurchases(), getPurchases({ all: true }), getAuditLog(150),
  ]);

/**
 * Corrects quantities and prices on purchases already logged.
 *
 * Batched because splitting a receipt total rewrites a whole day at once, and
 * the server applies the batch as one transaction.
 */
export const updatePurchases = (
  updates: Array<{ id: string; qty?: number; priceTotal?: number | null }>,
) => write("PATCH", "/purchases", { updates });

export const deletePurchase = (id: string) =>
  write("DELETE", `/purchases/${id}`, {});

/* ------------------------------------------------------------------ */
/* Push                                                                */
/* ------------------------------------------------------------------ */

export const getVapidKey = () => request<{ key: string }>("GET", "/push/key");

export const subscribePush = (subscription: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  userAgent?: string;
}) => request<{ ok: true }>("POST", "/push/subscribe", subscription);

export const testPush = () =>
  request<{ ok: true; sent: number; failed: number }>("POST", "/push/test");

/* ------------------------------------------------------------------ */
/* Audit Log                                                           */
/* ------------------------------------------------------------------ */

export const getAuditLog = (limit?: number) => {
  const query = limit ? `?limit=${limit}` : "";
  return read<AuditLogEntry[]>(`/audit-log${query}`).then((r) => r.value);
};

export { ApiRequestError };
