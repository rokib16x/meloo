import { receiveCallback } from "@modules/payments_online/service";
import { addressFrom } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

export const dynamic = "force-dynamic";

/**
 * Where payment services tell us what happened. Nothing is trusted from the message itself: each service's reader checks it with the
 * company's own keys. Services that send the customer's browser here (a form post) get a short page back instead of an empty answer.
 */
export async function POST(req: Request, { params }: { params: Promise<{ provider: string }> }): Promise<Response> {
  const { provider } = await params;
  const v = await rateLimit(rateKey("pay-webhook", addressFrom(req.headers)), { limit: 300, windowSec: 60 });
  if (!v.ok) return new Response(null, { status: 429, headers: { "retry-after": String(v.retryAfterSec) } });
  const raw = await req.text();
  if (raw.length > 100_000) return new Response(null, { status: 413 });
  const r = await receiveCallback(provider, { headers: req.headers, raw }).catch((e) => { console.error("payment callback", provider, e instanceof Error ? e.message : e); return null; });
  const browser = (req.headers.get("accept") ?? "").includes("text/html");
  if (browser) {
    return new Response("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>Payment</title><body style='font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem'><h1>Thank you</h1><p>Your payment is being confirmed. You can close this page, or go back to your invoice.</p>", { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }
  // Anything we could not use answers 200 as well, so a service does not keep resending a message that will never be accepted.
  return new Response(null, { status: r === null ? 500 : 200 });
}
