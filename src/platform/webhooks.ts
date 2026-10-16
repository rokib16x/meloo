import { createHmac, randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { Tx } from "./db/pool";
import { withTenant } from "./db/tx";
import { decryptSecret, encryptSecret } from "./auth/secrets";
import { enqueueTx, defineJob } from "./jobs";
import { assertGroup, type Ctx } from "./security/authorize";
import { UserError } from "./errors";

/** The business events a webhook can subscribe to. Internal hooks (price checks, approval checks) are not offered. */
export const WEBHOOK_EVENTS = ["invoice.posted", "invoice.cancelled", "stock.move", "pos.order.paid", "pos.session.closed", "rest.tab.paid", "interior.quote.accepted", "vehicle.created", "automation.fired"] as const;
const ADMIN = "base.security_admin";

export interface WebhookRow { id: string; url: string; events: string[]; is_active: boolean; last_status: string | null; last_at: string | null }

/** Private, loopback and link-local addresses: a webhook must not be able to reach into the server's own network. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    return mapped ? isPrivateAddress(mapped[1]!) : false;
  }
  const [a = 0, b = 0] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

const allowPrivate = () => process.env.MELOO_WEBHOOK_ALLOW_PRIVATE === "1";

export function checkWebhookUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new UserError("Enter a full address, like https://example.com/hook."); }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && allowPrivate())) throw new UserError("The address must start with https://.");
  if (u.username || u.password) throw new UserError("Leave the user name and password out of the address.");
  if (!allowPrivate() && (u.hostname === "localhost" || (isIP(u.hostname) && isPrivateAddress(u.hostname)))) throw new UserError("That address is on a private network, which webhooks can't reach.");
  return u;
}

/** Add a webhook. Returns its signing secret once; the receiver uses it to verify the signature header. */
export async function createWebhook(actor: Ctx, input: { url: string; events: string[] }): Promise<string> {
  const url = checkWebhookUrl(input.url).toString();
  const events = [...new Set(input.events)].filter((e) => (WEBHOOK_EVENTS as readonly string[]).includes(e));
  if (!events.length) throw new UserError("Choose at least one event.");
  const secret = "whsec_" + randomBytes(24).toString("base64url");
  await withTenant(actor.tenantId, async (tx) => {
    await assertGroup(tx, actor.userId, ADMIN);
    const r = await tx.query("INSERT INTO webhook (tenant_id, url, events, secret_enc, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id", [actor.tenantId, url, events, encryptSecret(Buffer.from(secret)), actor.userId]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'webhook.create','webhook',$3,$4)", [actor.tenantId, actor.userId, r.rows[0].id, JSON.stringify({ url, events })]);
  });
  return secret;
}

export async function listWebhooks(actor: Ctx): Promise<WebhookRow[]> {
  return withTenant(actor.tenantId, async (tx) => {
    await assertGroup(tx, actor.userId, ADMIN);
    return (await tx.query("SELECT id, url, events, is_active, last_status, last_at::text FROM webhook ORDER BY created_at DESC")).rows;
  });
}

export async function setWebhookActive(actor: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(actor.tenantId, async (tx) => {
    await assertGroup(tx, actor.userId, ADMIN);
    await tx.query("UPDATE webhook SET is_active = $2 WHERE id = $1", [id, active]);
  });
}

export async function deleteWebhook(actor: Ctx, id: string): Promise<void> {
  await withTenant(actor.tenantId, async (tx) => {
    await assertGroup(tx, actor.userId, ADMIN);
    await tx.query("DELETE FROM webhook WHERE id = $1", [id]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'webhook.delete','webhook',$3)", [actor.tenantId, actor.userId, id]);
  });
}

/** Called for every event, inside its transaction: queue one delivery per matching webhook. They go out after the transaction commits. */
export async function queueWebhooks(tx: Tx, tenantId: string, event: string, payload: unknown): Promise<void> {
  if (!(WEBHOOK_EVENTS as readonly string[]).includes(event)) return;
  const hooks = await tx.query("SELECT id FROM webhook WHERE is_active AND $1 = ANY(events)", [event]);
  if (!hooks.rowCount) return;
  const body = JSON.stringify({ event, at: new Date().toISOString(), tenant: tenantId, data: payload });
  if (body.length > 200_000) return;
  for (const h of hooks.rows) await enqueueTx(tx, tenantId, "webhook.deliver", { webhookId: h.id, event, body }, { maxAttempts: 6 });
}

/** The signature a receiver recomputes: HMAC-SHA256 over "<timestamp>.<body>" with the webhook's secret. */
export const signBody = (secret: string, timestamp: string, body: string): string => createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");

defineJob({
  type: "webhook.deliver",
  handler: async ({ tenantId, payload }) => {
    const { webhookId, event, body } = payload as { webhookId: string; event: string; body: string };
    const hook = await withTenant(tenantId, async (tx) => (await tx.query("SELECT url, secret_enc, is_active FROM webhook WHERE id = $1", [webhookId])).rows[0]);
    if (!hook || !hook.is_active) return;
    const url = checkWebhookUrl(hook.url);
    // Check where the name points right now, not only when the webhook was saved.
    if (!allowPrivate()) {
      const addrs = await lookup(url.hostname, { all: true });
      if (addrs.some((a) => isPrivateAddress(a.address))) throw new Error("The address resolves to a private network; not sent.");
    }
    const ts = String(Math.floor(Date.now() / 1000));
    let status = "error";
    try {
      const res = await fetch(url, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
        headers: { "Content-Type": "application/json", "User-Agent": "Meloo-Webhook/1", "X-Meloo-Event": event, "X-Meloo-Timestamp": ts, "X-Meloo-Signature": "sha256=" + signBody(decryptSecret(hook.secret_enc).toString(), ts, body) },
        body,
      });
      status = String(res.status);
      if (!res.ok) throw new Error(`The receiver answered ${res.status}.`);
    } catch (e) {
      status = status === "error" ? ((e as Error).name === "TimeoutError" ? "timeout" : "error") : status;
      throw e;
    } finally {
      await withTenant(tenantId, (tx) => tx.query("UPDATE webhook SET last_status = $2, last_at = now() WHERE id = $1", [webhookId, status]));
    }
  },
});
