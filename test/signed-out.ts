import { env } from "cloudflare:test";
import worker from "../src/worker/index";

/** The same request, from someone Cloudflare Access has not signed in. */
export const signedOut = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(
    worker.fetch(
      new Request(`https://pantry.test${path}`, init) as Parameters<typeof worker.fetch>[0],
      { ...env, ACCESS_OFF: undefined },
      { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext,
    ),
  );
