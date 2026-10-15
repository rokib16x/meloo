import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { check } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { queueMail } from "@/platform/mail/outbox";
import { type Ctx } from "@/platform/security/authorize";
import { getRow, updateRow } from "@/platform/data/crud";
import { catalogue } from "../index";
import type { SalesOrder } from "./service";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SHARE_DAYS = 30;

export interface SharedQuote {
  company: string; number: string; customer: string; valid_until: string | null; note: string | null;
  currency_total: { subtotal: string; tax_total: string; total: string };
  lines: { id: string; description: string; qty: string; unit_price: string; discount_pct: string; line_subtotal: string; is_optional: boolean }[];
  state: "open" | "accepted" | "closed";
  accepted_name: string | null;
  accepted_at: string | null;
}

/** Make a private link a customer can open without signing in. The link is returned once and only its hash is kept; each call makes a new one. */
export async function shareQuote(ctx: Ctx, orderId: string): Promise<{ path: string; expiresInDays: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    const o = await getRow<SalesOrder>(tx, ctx, catalogue, "sales.order", orderId);
    // Whoever may change this quote may share it; a read-only person may not.
    await updateRow(tx, ctx, catalogue, "sales.order", orderId, { note: o.note }, { locked: "ignore" });
    if (o.status !== "draft") throw new UserError("Only open quotes can be shared.");
    const secret = randomBytes(24).toString("base64url");
    await tx.query("INSERT INTO quote_share (tenant_id, order_id, token_hash, expires_at, created_by) VALUES ($1,$2,$3, now() + make_interval(days => $4), $5)", [ctx.tenantId, orderId, sha256(secret), SHARE_DAYS, ctx.userId]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'quote.share','sales_order',$3)", [ctx.tenantId, ctx.userId, orderId]);
    return { path: `/q/${ctx.tenantId}.${secret}`, expiresInDays: SHARE_DAYS };
  });
}

function split(token: string): [string, string] | null {
  const [t, s] = token.split(".");
  return t && s && UUID.test(t) ? [t, s] : null;
}

/** What the customer sees. The same "not found" for a wrong, expired or revoked link. */
export async function viewSharedQuote(token: string): Promise<SharedQuote | null> {
  const p = split(token);
  if (!p) return null;
  return withTenant(p[0], async (tx) => {
    const share = (await tx.query("SELECT s.id, s.order_id, s.accepted_at::text, s.accepted_name, s.expires_at < now() AS expired FROM quote_share s WHERE s.token_hash = $1", [sha256(p[1])])).rows[0];
    if (!share) return null;
    const o = (
      await tx.query(
        "SELECT o.number, o.status, o.valid_until::text, o.note, o.subtotal::text, o.tax_total::text, o.total::text, c.name AS customer, (SELECT name FROM tenant) AS company FROM sales_order o JOIN party c ON c.id = o.customer_id WHERE o.id = $1",
        [share.order_id],
      )
    ).rows[0];
    if (!o) return null;
    const lines = (
      await tx.query(
        "SELECT l.id, COALESCE(NULLIF(l.description, ''), pr.name) AS description, l.qty::text, l.unit_price::text, l.discount_pct::text, l.line_subtotal::text, l.is_optional FROM sales_line l JOIN product pr ON pr.id = l.product_id WHERE l.order_id = $1 ORDER BY l.seq",
        [share.order_id],
      )
    ).rows;
    const lapsed = o.valid_until && o.valid_until < new Date().toISOString().slice(0, 10);
    const state: SharedQuote["state"] = share.accepted_at ? "accepted" : share.expired || o.status !== "draft" || lapsed ? "closed" : "open";
    return { company: o.company, number: o.number, customer: o.customer, valid_until: o.valid_until, note: o.note, currency_total: { subtotal: o.subtotal, tax_total: o.tax_total, total: o.total }, lines, state, accepted_name: share.accepted_name, accepted_at: share.accepted_at };
  });
}

/**
 * The customer accepts the quote by typing their name, choosing any optional extras they want. It is recorded with the time and where it came
 * from, the extras chosen become firm lines, and the salesperson is emailed. The order is not confirmed by this: a person does that.
 */
export async function acceptSharedQuote(token: string, input: { name: string; chosenLineIds: string[]; from: string }): Promise<void> {
  const d = check(z.object({ name: z.string().trim().min(2, "Type your full name to accept.").max(120), chosenLineIds: z.array(z.string().uuid()).max(100), from: z.string().max(80) }), input, UserError);
  const p = split(token);
  if (!p) throw new UserError("This link isn't valid any more.");
  await withTenant(p[0], async (tx) => {
    const share = (await tx.query("SELECT s.id, s.order_id, s.created_by, s.accepted_at, s.expires_at < now() AS expired FROM quote_share s WHERE s.token_hash = $1 FOR UPDATE", [sha256(p[1])])).rows[0];
    if (!share || share.expired) throw new UserError("This link isn't valid any more.");
    if (share.accepted_at) throw new UserError("This quote was already accepted.");
    const o = (await tx.query("SELECT id, number, status, valid_until::text FROM sales_order WHERE id = $1 FOR UPDATE", [share.order_id])).rows[0];
    if (!o || o.status !== "draft" || (o.valid_until && o.valid_until < new Date().toISOString().slice(0, 10))) throw new UserError("This quote is no longer open. Please ask for a new one.");
    if (d.chosenLineIds.length) {
      const ok = await tx.query("UPDATE sales_line SET is_optional = false WHERE order_id = $1 AND is_optional AND id = ANY($2::uuid[])", [o.id, d.chosenLineIds]);
      if ((ok.rowCount ?? 0) !== new Set(d.chosenLineIds).size) throw new UserError("One of the extras you chose isn't on this quote.");
    }
    await tx.query(
      `UPDATE sales_order o SET subtotal = t.s, tax_total = t.x, total = t.s + t.x, updated_at = now()
         FROM (SELECT COALESCE(sum(line_subtotal), 0) AS s, COALESCE(sum(tax_amount), 0) AS x FROM sales_line WHERE order_id = $1 AND NOT is_optional) t WHERE o.id = $1`,
      [o.id],
    );
    await tx.query("UPDATE quote_share SET accepted_at = now(), accepted_name = $2, accepted_from = $3 WHERE id = $1", [share.id, d.name, d.from]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,NULL,'quote.accepted','sales_order',$2,$3)", [p[0], o.id, JSON.stringify({ name: d.name, from: d.from })]);
    const who = (await tx.query("SELECT email, name FROM app_user WHERE id = $1 AND is_active", [share.created_by])).rows[0];
    if (who) await queueMail(tx, p[0], { to: who.email, subject: `Quote ${o.number} accepted by ${d.name}`, text: `Hello ${who.name},\n\n${d.name} accepted quote ${o.number} online.${d.chosenLineIds.length ? ` They also chose ${d.chosenLineIds.length} optional extra${d.chosenLineIds.length === 1 ? "" : "s"}.` : ""}\n\nOpen the quote in Meloo to confirm it as an order.\n` });
  });
}

/** Has this quote been accepted online? (Staff screen.) */
export async function acceptanceFor(ctx: Ctx, orderId: string): Promise<{ name: string; at: string } | null> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow<SalesOrder>(tx, ctx, catalogue, "sales.order", orderId);
    const r = (await tx.query("SELECT accepted_name AS name, accepted_at::text AS at FROM quote_share WHERE order_id = $1 AND accepted_at IS NOT NULL ORDER BY accepted_at DESC LIMIT 1", [orderId])).rows[0];
    return r ?? null;
  });
}
