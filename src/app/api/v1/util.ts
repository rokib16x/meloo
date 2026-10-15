import { NextResponse } from "next/server";
import "@modules/index";
import { resolveApiToken } from "@/platform/api/tokens";
import type { SessionUser } from "@/platform/auth/session";
import { UserError } from "@/platform/errors";
import { ForbiddenError } from "@/platform/security/authorize";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

/** Run an API call as the person behind the bearer token. Always JSON; the person's permissions apply exactly as in the app. */
export async function api(req: Request, run: (s: SessionUser, page: number) => Promise<unknown>, opts: { write?: boolean; status?: number } = {}): Promise<Response> {
  const headers = { "Cache-Control": "private, no-store" };
  const s = await resolveApiToken(req.headers.get("authorization"));
  if (!s) return NextResponse.json({ error: "Send a valid API token as 'Authorization: Bearer <token>'." }, { status: 401, headers: { ...headers, "WWW-Authenticate": "Bearer" } });
  if (opts.write && s.scope !== "write") return NextResponse.json({ error: "This token is read-only. Make a token with write access." }, { status: 403, headers });
  const v = await rateLimit(rateKey("api", s.tenantId, s.userId), { limit: 600, windowSec: 60 });
  if (!v.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429, headers: { ...headers, "Retry-After": String(v.retryAfterSec) } });
  const page = Math.min(Math.max(Number(new URL(req.url).searchParams.get("page")) || 1, 1), 10_000);
  try {
    return NextResponse.json(await run(s, page), { headers, status: opts.status ?? 200 });
  } catch (e) {
    if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: 422, headers });
    if (e instanceof ForbiddenError) return NextResponse.json({ error: "Your token's owner may not read this." }, { status: 403, headers });
    console.error(e);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500, headers });
  }
}

/** The JSON body of a write call, with a size limit. Anything else is a person-facing error. */
export async function jsonBody(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 100_000) throw new UserError("The request is too large.");
  try {
    const v = JSON.parse(text) as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new UserError("Send a JSON object as the request body.");
}
