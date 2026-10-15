import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import "@modules/index";
import { runAllJobs } from "@/platform/jobs";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

/**
 * Run due background jobs once. For hosting where a worker process can't stay running: point a scheduler (cron, a platform's
 * scheduled trigger) at this every minute with `Authorization: Bearer $MELOO_JOBS_TOKEN`. Disabled until that token is set.
 */
export async function POST(req: Request): Promise<Response> {
  const token = process.env.MELOO_JOBS_TOKEN;
  if (!token) return new NextResponse(null, { status: 404 });
  const v = await rateLimit(rateKey("jobs-endpoint", "all"), { limit: 120, windowSec: 60 });
  if (!v.ok) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": String(v.retryAfterSec) } });
  const given = Buffer.from((req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(token);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await runAllJobs());
}
