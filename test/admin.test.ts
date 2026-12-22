import { describe, it, expect, beforeAll } from "vitest";
import { SELF, env } from "cloudflare:test";

const post = (path: string, body: unknown, cookie?: string) =>
  SELF.fetch(`https://pantry.test${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });

const get = (path: string, cookie?: string) =>
  SELF.fetch(`https://pantry.test${path}`, { headers: cookie ? { Cookie: cookie } : {} });

const cookieFrom = (res: Response) => (res.headers.get("Set-Cookie") ?? "").split(";")[0] ?? "";

let houseCookie: string;
let admin: { id: string; name: string; isAdmin: boolean };
let partner: { id: string; name: string; isAdmin: boolean };

beforeAll(async () => {
  await post("/api/setup", {
    householdName: "Our Kitchen",
    memberNames: ["Sam", "Riley"],
  });

  houseCookie = "";
  const session = await get("/api/session", houseCookie);
  const { members } = await session.json<{ members: typeof admin[] }>();
  admin = members[0]!;
  partner = members[1]!;
});

describe("superadmin profile", () => {
  it("marks the first member named at setup as the owner", () => {
    expect(admin).toMatchObject({ name: "Sam", isAdmin: true });
    expect(partner).toMatchObject({ name: "Riley", isAdmin: false });
  });

  it("lets either profile be picked, from either one", async () => {
    const asAdmin = await post("/api/profile", { memberId: admin.id }, houseCookie);
    expect(asAdmin.status).toBe(200);
    const session = await get("/api/session", cookieFrom(asAdmin));
    expect(await session.json()).toMatchObject({ memberId: admin.id });

    const away = await post("/api/profile", { memberId: partner.id }, cookieFrom(asAdmin));
    expect((await post("/api/profile", { memberId: admin.id }, cookieFrom(away))).status).toBe(200);
  });
});

describe("item price", () => {
  let cookie: string;

  beforeAll(async () => {
    await env.DB.prepare("DELETE FROM household").run();
    await post("/api/setup", {
      householdName: "Prices",
      memberNames: ["Buyer"],
    });
    const login = "";
    const { members } = await (await get("/api/session", login)).json<{ members: typeof admin[] }>();
    cookie = cookieFrom(await post("/api/profile", { memberId: members[0]!.id }, login));
  });

  it("stores a price as integer minor units", async () => {
    const res = await post("/api/items", { name: "Rice", defaultPrice: 34000 }, cookie);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ defaultPrice: 34000 });
  });

  it("treats a missing price as null rather than zero", async () => {
    const res = await post("/api/items", { name: "Salt" }, cookie);
    expect(await res.json()).toMatchObject({ defaultPrice: null });
  });

  it("rejects a fractional price, which would corrupt every total downstream", async () => {
    const res = await post("/api/items", { name: "Sugar", defaultPrice: 12.5 }, cookie);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "invalid_price" });
  });

  it("rejects a negative price", async () => {
    expect((await post("/api/items", { name: "Tea", defaultPrice: -1 }, cookie)).status).toBe(400);
  });

  it("clears the price when set back to null", async () => {
    const created = await (
      await post("/api/items", { name: "Oil", defaultPrice: 25000 }, cookie)
    ).json<{ id: string }>();

    const res = await SELF.fetch(`https://pantry.test/api/items/${created.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ defaultPrice: null }),
    });
    expect(await res.json()).toMatchObject({ defaultPrice: null });
  });
});
