// Who may use the app at all is Cloudflare Access's decision: it signs people in
// (with a passkey) in front of the Worker and vouches for them with a signed
// token on every request.
//
// The token is checked here as well as at the edge, so that removing the Access
// application by mistake closes the app instead of opening it to anyone.

import { verifyWithJwks } from "hono/jwt";
import type { Env } from "./env";

/** Cloudflare rotates its signing keys about every six weeks, with an overlap. */
const CERTS_TTL_SECONDS = 60 * 60;

/**
 * True when Access vouches for this request. Throws if the signing keys can't be
 * fetched: that says nothing about the person, so it must not sign them out.
 */
export async function passedAccess(req: Request, env: Env): Promise<boolean> {
  // Local dev and tests have no Access in front of them. Lives in .dev.vars, never
  // in wrangler.jsonc.
  if (env.ACCESS_OFF === "true") return true;

  // The same token either way, and checked the same way. The cookie covers the
  // header not surviving the static-assets router in front of this Worker.
  const token =
    req.headers.get("Cf-Access-Jwt-Assertion") ??
    /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(req.headers.get("Cookie") ?? "")?.[1];
  if (!token || !env.ACCESS_TEAM || !env.ACCESS_AUD) return false;

  try {
    await verifyWithJwks(
      token,
      {
        jwks_uri: `${env.ACCESS_TEAM}/cdn-cgi/access/certs`,
        allowedAlgorithms: ["RS256"],
        verification: { iss: env.ACCESS_TEAM, aud: env.ACCESS_AUD },
      },
      { cf: { cacheTtl: CERTS_TTL_SECONDS, cacheEverything: true } } as RequestInit,
    );
    return true;
  } catch (err) {
    // hono names everything that is wrong with the token itself "Jwt...".
    if (err instanceof Error && err.name.startsWith("Jwt")) return false;
    throw err;
  }
}
