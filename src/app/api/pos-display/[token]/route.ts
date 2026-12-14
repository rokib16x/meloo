import { readDisplay } from "@modules/pos/display";
import { addressFrom } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

export const dynamic = "force-dynamic";

/** What a linked customer screen shows right now. A screen asks every second or so, so the limit is generous. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  const v = await rateLimit(rateKey("pos-display", addressFrom(req.headers)), { limit: 240, windowSec: 60 });
  if (!v.ok) return new Response(null, { status: 429, headers: { "retry-after": String(v.retryAfterSec) } });
  const d = await readDisplay(token).catch(() => null);
  if (!d) return new Response(null, { status: 404 });
  return Response.json(d, { headers: { "Cache-Control": "private, no-store" } });
}
