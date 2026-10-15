import { NextResponse } from "next/server";
import "@modules/index";
import { resolveApiToken } from "@/platform/api/tokens";
import type { SessionUser } from "@/platform/auth/session";
import { ForbiddenError } from "@/platform/security/authorize";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

/** Run an API call as the person behind the bearer token. Always JSON; the person's permissions apply exactly as in the app. */
export async function api(req: Request, run: (s: SessionUser, page: number) => Promise<unknown>): Promise<Response> {
  const headers = { "Cache-Control": "private, no-store" };
  const s = await resolveApiToken(req.headers.get("authorization"));
  if (!s) return NextResponse.json({ error: "Send a valid API token as 'Authorization: Bearer <token>'." }, { status: 401, headers: { ...headers, "WWW-Authenticate": "Bearer" } });
  const v = await rateLimit(rateKey("api", s.tenantId, s.userId), { limit: 600, windowSec: 60 });
  if (!v.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429, headers: { ...headers, "Retry-After": String(v.retryAfterSec) } });
  const page = Math.min(Math.max(Number(new URL(req.url).searchParams.get("page")) || 1, 1), 10_000);
  try {
    return NextResponse.json(await run(s, page), { headers });
  } catch (e) {
    if (e instanceof ForbiddenError) return NextResponse.json({ error: "Your token's owner may not read this." }, { status: 403, headers });
    console.error(e);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500, headers });
  }
}
