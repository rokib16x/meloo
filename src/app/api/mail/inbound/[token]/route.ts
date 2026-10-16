import { receiveInbound, type InboundMessage } from "@modules/mail_gateway/service";
import { addressFrom } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";

export const dynamic = "force-dynamic";
const MAX = 2_000_000;

const pick = (o: Record<string, unknown>, ...keys: string[]): string | undefined => {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) return v;
  }
  return undefined;
};

/** Postmark, a generic JSON post, and the form posts of Mailgun and SendGrid, all read into one shape. */
function read(contentType: string, raw: string, form: FormData | null): InboundMessage {
  if (contentType.includes("json")) {
    const j = JSON.parse(raw) as Record<string, unknown>;
    const headers = Array.isArray(j.Headers) ? (j.Headers as { Name?: string; Value?: string }[]) : [];
    const header = (n: string) => headers.find((h) => h.Name?.toLowerCase() === n)?.Value;
    const full = (j.FromFull ?? {}) as { Email?: string; Name?: string };
    return {
      from: pick(j, "from", "From", "sender") ?? full.Email ?? "",
      fromName: pick(j, "fromName", "FromName") ?? full.Name,
      subject: pick(j, "subject", "Subject"),
      text: pick(j, "text", "TextBody", "body", "plain"),
      messageId: pick(j, "messageId", "MessageID", "message_id") ?? header("message-id"),
      autoReply: !!(header("auto-submitted") && header("auto-submitted") !== "no") || /bulk|auto_reply|junk/i.test(header("precedence") ?? ""),
    };
  }
  const f = form ?? new FormData();
  const get = (...keys: string[]) => keys.map((k) => f.get(k)).find((v): v is string => typeof v === "string" && v.trim() !== "");
  const headers = get("message-headers", "headers") ?? "";
  return {
    from: get("from", "sender", "From") ?? "",
    subject: get("subject", "Subject"),
    text: get("text", "body-plain", "stripped-text"),
    messageId: get("Message-Id", "message-id", "Message-ID"),
    autoReply: /^auto-submitted:\s*(?!no)/im.test(headers) || /^precedence:\s*(bulk|junk|auto_reply)/im.test(headers),
  };
}

/** Where a mail service posts what it receives for an address. The secret in the web address says which company and which address. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  const v = await rateLimit(rateKey("mail-inbound", addressFrom(req.headers)), { limit: 300, windowSec: 60 });
  if (!v.ok) return new Response(null, { status: 429, headers: { "retry-after": String(v.retryAfterSec) } });
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX) return new Response(null, { status: 413 });
  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  let msg: InboundMessage;
  try {
    if (contentType.includes("json")) {
      const raw = await req.text();
      if (raw.length > MAX) return new Response(null, { status: 413 });
      msg = read(contentType, raw, null);
    } else if (contentType.includes("form")) msg = read(contentType, "", await req.formData());
    else return new Response(JSON.stringify({ error: "Send JSON or a form." }), { status: 415, headers: { "content-type": "application/json" } });
  } catch {
    return new Response(JSON.stringify({ error: "Could not read the message." }), { status: 400, headers: { "content-type": "application/json" } });
  }
  const r = await receiveInbound(token, msg).catch((e) => { console.error("inbound mail", e instanceof Error ? e.message : e); return undefined; });
  if (r === undefined) return new Response(null, { status: 500 });
  if (r === null) return new Response(null, { status: 404 });
  // A "failed" outcome still answers 200: the service delivered it fine, and a retry would not help.
  return new Response(JSON.stringify({ ok: r.outcome !== "failed", outcome: r.outcome }), { headers: { "content-type": "application/json" } });
}
