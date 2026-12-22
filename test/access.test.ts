import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { sign } from "hono/jwt";
import { passedAccess } from "../src/worker/access";
import type { Env } from "../src/worker/env";
import { signedOut } from "./signed-out";

const TEAM = "https://team.cloudflareaccess.com";
const env = { ACCESS_TEAM: TEAM, ACCESS_AUD: "pantry-aud" } as Env;
const now = Math.floor(Date.now() / 1000);
const good = { iss: TEAM, aud: ["pantry-aud"], iat: now, nbf: now, exp: now + 600 };

type Key = JsonWebKey & { kid: string; alg: string };
let ours: Key;
let certs: { keys: Key[] };
let theirs: Key;

const pair = async (kid: string) => {
  const { privateKey, publicKey } = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const jwk = async (k: CryptoKey) =>
    ({ ...((await crypto.subtle.exportKey("jwk", k)) as JsonWebKey), kid, alg: "RS256" }) as Key;
  return { priv: await jwk(privateKey), pub: await jwk(publicKey) };
};

beforeAll(async () => {
  const a = await pair("k1");
  ours = a.priv;
  certs = { keys: [a.pub] };
  theirs = (await pair("k1")).priv; // same key id, different key
});
afterEach(() => vi.unstubAllGlobals());

const check = async (claims: object, key: Key = ours, using: Env = env) => {
  vi.stubGlobal("fetch", async () => Response.json(certs));
  const token = await sign(claims as Parameters<typeof sign>[0], key as Parameters<typeof sign>[1], "RS256");
  return passedAccess(
    new Request("https://pantry.test/api/list", { headers: { "Cf-Access-Jwt-Assertion": token } }),
    using,
  );
};

describe("Cloudflare Access", () => {
  it("lets in someone Access signed in", async () => {
    expect(await check(good)).toBe(true);
  });

  it("reads the token from Access's cookie too, and checks it just the same", async () => {
    vi.stubGlobal("fetch", async () => Response.json(certs));
    const withCookie = async (key: Key) =>
      passedAccess(
        new Request("https://pantry.test/", {
          headers: { Cookie: `a=1; CF_Authorization=${await sign(good, key as Parameters<typeof sign>[1], "RS256")}; b=2` },
        }),
        env,
      );
    expect(await withCookie(ours)).toBe(true);
    expect(await withCookie(theirs)).toBe(false);
  });

  it("refuses a token for another app, another team, or past its time", async () => {
    expect(await check({ ...good, aud: ["some-other-app"] })).toBe(false);
    expect(await check({ ...good, iss: "https://evil.cloudflareaccess.com" })).toBe(false);
    expect(await check({ ...good, exp: now - 1 })).toBe(false);
  });

  it("refuses a forged signature", async () => {
    expect(await check(good, theirs)).toBe(false);
  });

  it("refuses everyone when it has not been configured", async () => {
    expect(await check(good, ours, {} as Env)).toBe(false);
    expect(await check(good, ours, { ACCESS_TEAM: TEAM } as Env)).toBe(false);
  });

  it("does not call an outage of the key server a sign-out", async () => {
    const token = await sign(good, ours as Parameters<typeof sign>[1], "RS256");
    vi.stubGlobal("fetch", async () => new Response("down", { status: 503 }));
    const req = new Request("https://pantry.test/", { headers: { "Cf-Access-Jwt-Assertion": token } });
    await expect(passedAccess(req, env)).rejects.toThrow();
  });

  it("guards every endpoint, including setup and the session", async () => {
    for (const path of ["/api/session", "/api/list", "/api/items", "/api/push/key", "/api/login", "/api/nope"]) {
      expect((await signedOut(path)).status, path).toBe(401);
    }
    const setup = await signedOut("/api/setup", { method: "POST", body: JSON.stringify({ memberNames: ["Mallory"] }) });
    expect(setup.status).toBe(401);
  });
});
