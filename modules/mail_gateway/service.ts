import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { check } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const ALIAS = "mail_gateway.alias";
const INBOUND = "mail_gateway.inbound";
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Target = "ticket" | "lead";
export interface Alias { id: string; name: string; target: Target; is_active: boolean; received: number; last_received_at: string | null }
export interface InboundRow { id: string; alias_name: string; from_email: string; subject: string | null; outcome: "created" | "replied" | "ignored" | "failed"; detail: string | null; created_at: string }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("An address with that name already exists.");
  throw err;
};

// ---------------------------------------------------------------- set up (staff)

export async function listAliases(ctx: Ctx): Promise<Alias[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ALIAS, "read");
    return (await tx.query("SELECT id, name, target, is_active, received, last_received_at::text FROM mail_alias ORDER BY name")).rows as Alias[];
  });
}

/** Make an address. The private web address the mail service posts to is shown once (as `token`); a lost one is replaced with `renewAlias`. */
export async function createAlias(ctx: Ctx, input: { name: string; target: Target }): Promise<{ id: string; token: string }> {
  const d = check(z.object({ name: z.string().trim().min(1, "Give the address a name.").max(80), target: z.enum(["ticket", "lead"], { message: "Choose what messages become." }) }), input, UserError);
  const secret = randomBytes(24).toString("base64url");
  const id = await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ALIAS, "create");
    return (await tx.query("INSERT INTO mail_alias (tenant_id, name, target, token_hash, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id", [ctx.tenantId, d.name, d.target, sha256(secret), ctx.userId])).rows[0].id as string;
  }).catch(friendly);
  return { id, token: `${ctx.tenantId}.${secret}` };
}

export async function renewAlias(ctx: Ctx, id: string): Promise<{ token: string }> {
  const secret = randomBytes(24).toString("base64url");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ALIAS, "write");
    const r = await tx.query("UPDATE mail_alias SET token_hash = $2 WHERE id = $1 RETURNING id", [id, sha256(secret)]);
    if (!r.rowCount) throw new UserError("That address isn't available.");
  });
  return { token: `${ctx.tenantId}.${secret}` };
}

export async function setAliasActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ALIAS, "write");
    await tx.query("UPDATE mail_alias SET is_active = $2 WHERE id = $1", [id, active]);
  });
}

export async function deleteAlias(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ALIAS, "delete");
    await tx.query("DELETE FROM mail_alias WHERE id = $1", [id]);
  });
}

export async function listInbound(ctx: Ctx, limit = 100): Promise<InboundRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, INBOUND, "read");
    return (await tx.query(
      "SELECT i.id, a.name AS alias_name, i.from_email, i.subject, i.outcome, i.detail, i.created_at::text FROM mail_inbound i JOIN mail_alias a ON a.id = i.alias_id ORDER BY i.created_at DESC LIMIT $1",
      [Math.min(limit, 500)],
    )).rows as InboundRow[];
  });
}

// ---------------------------------------------------------------- receiving (no sign-in: the private address is the key)

export interface InboundMessage { from: string; fromName?: string; subject?: string; text?: string; messageId?: string; autoReply?: boolean }
/** What apps see when a message arrives. A handler that makes or updates something fills in `result`. */
export interface InboundPayload { aliasId: string; target: Target; fromEmail: string; fromName: string; subject: string; body: string; messageId: string | null; result: { handled: boolean; outcome?: "created" | "replied"; detail?: string } }

const EMAIL = /[^\s<>"',;]+@[^\s<>"',;]+\.[^\s<>"',;]+/;
/** "Nadia <nadia@x.test>" or "nadia@x.test" to the address alone, lower case. */
export function addressOf(raw: string): string | null {
  const m = EMAIL.exec(raw);
  return m ? m[0].toLowerCase() : null;
}
const AUTOMATED = /^(mailer-daemon|postmaster|no-?reply|donotreply|do-not-reply|bounce|bounces|notifications?)@/i;

/**
 * A message arrived for an address. It is cut to a safe size, ignored if it is an automatic reply (so two robots never loop), ignored if it is a
 * repeat of one already handled, and otherwise offered to the apps that listen (Helpdesk makes a ticket, CRM a lead). Every message is logged.
 */
export async function receiveInbound(token: string, msg: InboundMessage): Promise<{ outcome: "created" | "replied" | "ignored" | "failed"; detail?: string } | null> {
  const [tenantId, secret] = token.split(".");
  if (!tenantId || !secret || !UUID.test(tenantId)) return null;
  return withTenant(tenantId, async (tx) => {
    const alias = (await tx.query("SELECT id, target FROM mail_alias WHERE token_hash = $1 AND is_active", [sha256(secret)])).rows[0] as { id: string; target: Target } | undefined;
    if (!alias) return null;
    const fromEmail = addressOf(msg.from ?? "");
    const subject = (msg.subject ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, 300);
    const body = (msg.text ?? "").replace(/\r\n/g, "\n").trim().slice(0, 20000);
    const messageId = msg.messageId?.trim().slice(0, 300) || null;
    const log = async (outcome: "created" | "replied" | "ignored" | "failed", detail?: string) => {
      await tx.query("INSERT INTO mail_inbound (tenant_id, alias_id, message_id, from_email, subject, outcome, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)", [tenantId, alias.id, messageId, fromEmail ?? (msg.from ?? "").slice(0, 200), subject || null, outcome, detail ?? null]);
      await tx.query("UPDATE mail_alias SET received = received + 1, last_received_at = now() WHERE id = $1", [alias.id]);
      return { outcome, detail };
    };
    if (messageId && (await tx.query("SELECT 1 FROM mail_inbound WHERE alias_id = $1 AND message_id = $2", [alias.id, messageId])).rowCount) return { outcome: "ignored" as const, detail: "Already received." };
    if (!fromEmail) return log("ignored", "No sender address.");
    if (msg.autoReply || AUTOMATED.test(fromEmail)) return log("ignored", "Automatic message.");
    if (!subject && !body) return log("ignored", "Empty message.");
    const first = (await tx.query("SELECT id FROM app_user WHERE is_active ORDER BY created_at, id LIMIT 1")).rows[0]?.id as string | undefined;
    if (!first) return log("failed", "The company has no users.");
    const payload: InboundPayload = { aliasId: alias.id, target: alias.target, fromEmail, fromName: (msg.fromName ?? "").trim().slice(0, 120) || fromEmail, subject: subject || "(no subject)", body, messageId, result: { handled: false } };
    await emit<InboundPayload>(tx, { tenantId, userId: first }, "mail.inbound", payload);
    if (!payload.result.handled) return log("failed", alias.target === "ticket" ? "Helpdesk isn't switched on, or has no team or stage." : "CRM isn't switched on.");
    return log(payload.result.outcome ?? "created", payload.result.detail);
  });
}

