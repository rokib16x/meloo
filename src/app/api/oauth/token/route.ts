import { exchangeClientCredentials } from "@/platform/api/oauth";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

export const dynamic = "force-dynamic";

const noStore = { "cache-control": "no-store", pragma: "no-cache" };
const fail = (error: string, status: number, description: string) => Response.json({ error, error_description: description }, { status, headers: noStore });

/**
 * OAuth 2 token endpoint (RFC 6749 section 4.4): POST grant_type=client_credentials with the client id and secret, either as form fields
 * or in an HTTP Basic header. The answer is a bearer access token for /api/v1 that lasts an hour.
 */
export async function POST(req: Request): Promise<Response> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.includes("application/x-www-form-urlencoded")) return fail("invalid_request", 400, "Send the request as application/x-www-form-urlencoded.");
  const body = new URLSearchParams(await req.text());
  if (body.get("grant_type") !== "client_credentials") return fail("unsupported_grant_type", 400, "Only grant_type=client_credentials is supported.");
  let id = body.get("client_id") ?? "";
  let secret = body.get("client_secret") ?? "";
  const basic = /^Basic\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  if (basic) {
    const [bid, ...rest] = Buffer.from(basic[1]!, "base64").toString("utf8").split(":");
    id = decodeURIComponent(bid ?? "");
    secret = decodeURIComponent(rest.join(":"));
  }
  if (!id || !secret) return fail("invalid_request", 400, "Send client_id and client_secret.");
  // Guessing a secret is slowed down per client id, so one integration's mistakes do not lock out another.
  const verdict = await rateLimit(rateKey("oauth-client", id), { limit: 30, windowSec: 10 * 60 });
  if (!verdict.ok) return Response.json({ error: "temporarily_unavailable", error_description: "Too many attempts. Try again later." }, { status: 429, headers: { ...noStore, "retry-after": String(verdict.retryAfterSec) } });
  const r = await exchangeClientCredentials(id, secret, body.get("scope") ?? undefined);
  if (!r.ok) return r.error === "invalid_scope" ? fail("invalid_scope", 400, "That scope is not allowed for this client.") : fail("invalid_client", 401, "Unknown client or wrong secret.");
  const { ok: _ok, ...token } = r;
  return Response.json(token, { headers: noStore });
}
