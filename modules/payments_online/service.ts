import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { encryptSecret, decryptSecret } from "@/platform/auth/secrets";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { check, uuid } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { baseCurrencyTx } from "../accounting/currency";
import { registerPaymentInTx } from "../billing/service";
import { availableProviders, providerDef, type Fetcher, type Outcome } from "./providers";

const PROVIDER = "payments_online.provider";
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const realFetch: Fetcher = (url, init) => fetch(url, init as RequestInit);

export interface ProviderRow { code: string; label: string; enabled: boolean; mode: "test" | "live"; journal_id: string | null; outlet_id: string | null; fields: { key: string; label: string; secret: boolean; hint?: string; set: boolean; value: string }[] }

// ---------------------------------------------------------------- settings (staff)

/** Every payment service we know, with what this company has saved. Secrets are reported only as "set". */
export async function listProviders(ctx: Ctx): Promise<ProviderRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PROVIDER, "read");
    const saved = new Map((await tx.query("SELECT code, enabled, mode, config_enc, journal_id, outlet_id FROM pay_provider")).rows.map((r) => [r.code as string, r]));
    return availableProviders().map((def) => {
      const row = saved.get(def.code);
      const cfg: Record<string, string> = row ? JSON.parse(decryptSecret(row.config_enc as string).toString("utf8")) : {};
      return {
        code: def.code, label: def.label, enabled: !!row?.enabled, mode: (row?.mode as "test" | "live") ?? "test", journal_id: (row?.journal_id as string) ?? null, outlet_id: (row?.outlet_id as string) ?? null,
        fields: def.fields.map((f) => ({ key: f.key, label: f.label, secret: !!f.secret, hint: f.hint, set: !!cfg[f.key], value: f.secret ? "" : cfg[f.key] ?? "" })),
      };
    });
  });
}

const saveInput = z.object({
  code: z.string().min(1),
  enabled: z.boolean(),
  mode: z.enum(["test", "live"]),
  journalId: uuid("Choose the bank or cash journal the money goes to."),
  outletId: uuid("Choose the outlet."),
  config: z.record(z.string(), z.string().max(500)).default({}),
});

/** Save a payment service's settings. A blank secret keeps the one already saved. Payments arriving online are booked as the person who saves. */
export async function saveProvider(ctx: Ctx, raw: z.input<typeof saveInput>): Promise<void> {
  const d = check(saveInput, raw, UserError);
  const def = providerDef(d.code);
  if (!def) throw new UserError("That payment service isn't available.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PROVIDER, "write");
    const j = (await tx.query("SELECT kind FROM journal WHERE id = $1 AND is_active", [d.journalId])).rows[0];
    if (!j || (j.kind !== "bank" && j.kind !== "cash")) throw new UserError("Choose a bank or cash journal.");
    const before = (await tx.query("SELECT config_enc FROM pay_provider WHERE code = $1", [d.code])).rows[0];
    const old: Record<string, string> = before ? JSON.parse(decryptSecret(before.config_enc as string).toString("utf8")) : {};
    const config: Record<string, string> = {};
    for (const f of def.fields) {
      const v = (d.config[f.key] ?? "").trim();
      config[f.key] = v || old[f.key] || "";
    }
    if (d.enabled) for (const f of def.fields) if (!config[f.key]) throw new UserError(`Fill in "${f.label}" before switching ${def.label} on.`);
    await tx.query(
      `INSERT INTO pay_provider (tenant_id, code, enabled, mode, config_enc, journal_id, outlet_id, configured_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (tenant_id, code) DO UPDATE SET enabled = $3, mode = $4, config_enc = $5, journal_id = $6, outlet_id = $7, configured_by = $8, updated_at = now()`,
      [ctx.tenantId, d.code, d.enabled, d.mode, encryptSecret(Buffer.from(JSON.stringify(config), "utf8")), d.journalId, d.outletId, ctx.userId],
    );
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, detail) VALUES ($1,$2,'payments_online.provider.save',$3,$4)", [ctx.tenantId, ctx.userId, PROVIDER, JSON.stringify({ code: d.code, enabled: d.enabled, mode: d.mode })]);
  });
}

// ---------------------------------------------------------------- pay links

/** What is still owed on a posted customer invoice, in its own currency. */
const RESIDUAL = `(i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation a WHERE a.invoice_id = i.id OR a.refund_id = i.id), 0))`;

/** Make (or replace) the link a customer pays an invoice through. The secret part is shown once; only its hash is kept. */
export async function createPayLink(ctx: Ctx, invoiceId: string): Promise<{ token: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "billing.invoice", "write");
    const inv = (await tx.query(`SELECT i.kind, i.status, ${RESIDUAL}::numeric(20,2)::text AS residual FROM invoice i WHERE i.id = $1`, [invoiceId])).rows[0];
    if (!inv) throw new UserError("That invoice isn't available.");
    if (inv.kind !== "out_invoice") throw new UserError("Only customer invoices can be paid online.");
    if (inv.status !== "posted") throw new UserError("Post the invoice before sending a payment link.");
    if (Number(inv.residual) <= 0) throw new UserError("This invoice is already paid.");
    const secret = randomBytes(24).toString("base64url");
    await tx.query(
      `INSERT INTO pay_link (tenant_id, invoice_id, token_hash, created_by) VALUES ($1,$2,$3,$4)
       ON CONFLICT (tenant_id, invoice_id) DO UPDATE SET token_hash = $3, created_by = $4, created_at = now()`,
      [ctx.tenantId, invoiceId, sha256(secret), ctx.userId],
    );
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'payments_online.link','billing.invoice',$3)", [ctx.tenantId, ctx.userId, invoiceId]);
    return { token: `${ctx.tenantId}.${secret}` };
  });
}

function split(token: string): [string, string] | null {
  const [t, s] = token.split(".");
  return t && s && UUID.test(t) ? [t, s] : null;
}

export interface PayView { company: string; number: string; party_name: string; currency: string | null; total: string; residual: string; due_date: string; providers: { code: string; label: string }[] }

/** What a customer sees on their payment page. Nothing for a wrong link. */
export async function viewPayLink(token: string): Promise<PayView | null> {
  const p = split(token);
  if (!p) return null;
  return withTenant(p[0], async (tx) => {
    const r = (await tx.query(
      `SELECT (SELECT name FROM tenant) AS company, i.number, pa.name AS party_name, i.currency, i.total::text, ${RESIDUAL}::numeric(20,2)::text AS residual, i.due_date::text, i.status
         FROM pay_link l JOIN invoice i ON i.id = l.invoice_id JOIN party pa ON pa.id = i.party_id WHERE l.token_hash = $1`,
      [sha256(p[1])],
    )).rows[0];
    if (!r || r.status !== "posted") return null;
    const providers = (await tx.query("SELECT code FROM pay_provider WHERE enabled ORDER BY code")).rows.map((x) => x.code as string).filter((c) => providerDef(c)).map((c) => ({ code: c, label: providerDef(c)!.label }));
    return { company: r.company, number: r.number, party_name: r.party_name, currency: r.currency, total: r.total, residual: r.residual, due_date: r.due_date, providers };
  });
}

/** Where the customer should go to pay: records the attempt for what is owed right now and asks the service to start a checkout. */
export async function startPayment(token: string, code: string, baseUrl: string, fetcher: Fetcher = realFetch): Promise<{ redirectUrl: string }> {
  const p = split(token);
  const def = providerDef(code);
  if (!p || !def) throw new UserError("This payment link isn't valid.");
  const tenantId = p[0];
  const prepared = await withTenant(tenantId, async (tx) => {
    const l = (await tx.query("SELECT invoice_id FROM pay_link WHERE token_hash = $1", [sha256(p[1])])).rows[0];
    if (!l) throw new UserError("This payment link isn't valid.");
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`pay:${l.invoice_id}`]);
    const inv = (await tx.query(`SELECT i.id, i.number, i.status, i.party_id, i.currency, pa.name AS party_name, pa.email, ${RESIDUAL}::numeric(20,2)::text AS residual FROM invoice i JOIN party pa ON pa.id = i.party_id WHERE i.id = $1`, [l.invoice_id])).rows[0];
    if (!inv || inv.status !== "posted") throw new UserError("This invoice can't be paid online.");
    if (Number(inv.residual) <= 0) throw new UserError("This invoice is already paid.");
    const prov = (await tx.query("SELECT id, mode, config_enc FROM pay_provider WHERE code = $1 AND enabled", [code])).rows[0];
    if (!prov) throw new UserError("That way of paying isn't available.");
    const currency = (inv.currency as string | null) ?? (await baseCurrencyTx(tx));
    const reference = `${tenantId.replace(/-/g, "")}-${randomBytes(12).toString("hex")}`;
    // Earlier attempts that never finished are closed, so a stale callback can't book a second payment.
    await tx.query("UPDATE pay_transaction SET state = 'cancelled', completed_at = now() WHERE invoice_id = $1 AND state = 'pending'", [inv.id]);
    await tx.query("INSERT INTO pay_transaction (tenant_id, provider_id, invoice_id, party_id, amount, currency, reference) VALUES ($1,$2,$3,$4,$5,$6,$7)", [tenantId, prov.id, inv.id, inv.party_id, inv.residual, inv.currency, reference]);
    return { reference, amount: inv.residual as string, currency, number: inv.number as string, name: inv.party_name as string, email: (inv.email as string | null) ?? undefined, mode: prov.mode as "test" | "live", config: JSON.parse(decryptSecret(prov.config_enc as string).toString("utf8")) as Record<string, string> };
  });
  const back = `${baseUrl}/pay/${token}`;
  try {
    const r = await def.checkout(prepared.config, prepared.mode, {
      reference: prepared.reference, amount: prepared.amount, currency: prepared.currency, description: `Invoice ${prepared.number}`,
      successUrl: `${back}?paid=1`, cancelUrl: `${back}?cancelled=1`, callbackUrl: `${baseUrl}/api/pay/webhook/${code}`, baseUrl, customerName: prepared.name, customerEmail: prepared.email,
    }, fetcher);
    if (r.providerRef) await withTenant(tenantId, (tx) => tx.query("UPDATE pay_transaction SET provider_ref = $2 WHERE reference = $1", [prepared.reference, r.providerRef]));
    return { redirectUrl: r.redirectUrl };
  } catch (e) {
    await withTenant(tenantId, (tx) => tx.query("UPDATE pay_transaction SET state = 'failed', error = $2, completed_at = now() WHERE reference = $1", [prepared.reference, String((e as Error).message ?? e).slice(0, 300)]));
    throw new UserError("The payment service didn't accept the request. Try again, or pay another way.");
  }
}

// ---------------------------------------------------------------- results from the service

const tenantOf = (reference: string): string | null => {
  const hex = reference.slice(0, 32);
  if (!/^[0-9a-f]{32}$/.test(hex)) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

/**
 * A message from a payment service to our callback address. The message is checked with that company's own keys (a signature, or by asking the
 * service), and only then is the payment booked. Safe to receive twice: a finished attempt is left alone.
 */
export async function receiveCallback(code: string, msg: { headers: Headers; raw: string }, fetcher: Fetcher = realFetch): Promise<{ handled: boolean }> {
  const def = providerDef(code);
  const ref = def?.peekReference(msg.raw);
  const tenantId = ref ? tenantOf(ref) : null;
  if (!def || !ref || !tenantId) return { handled: false };
  const trusted = await withTenant(tenantId, async (tx) => {
    const prov = (await tx.query("SELECT mode, config_enc FROM pay_provider WHERE code = $1 AND enabled", [code])).rows[0];
    if (!prov) return null;
    return { mode: prov.mode as "test" | "live", config: JSON.parse(decryptSecret(prov.config_enc as string).toString("utf8")) as Record<string, string> };
  });
  if (!trusted) return { handled: false };
  const outcome = await def.outcome(trusted.config, trusted.mode, msg, fetcher).catch(() => null);
  if (!outcome) return { handled: false };
  await withTenant(tenantId, (tx) => applyOutcomeTx(tx, tenantId, outcome));
  return { handled: true };
}

async function applyOutcomeTx(tx: Tx, tenantId: string, o: Outcome): Promise<void> {
  await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`pay-ref:${o.reference}`]);
  const t = (await tx.query("SELECT t.id, t.state, t.invoice_id, t.party_id, t.amount::text, t.currency, p.journal_id, p.outlet_id, p.configured_by FROM pay_transaction t JOIN pay_provider p ON p.id = t.provider_id WHERE t.reference = $1", [o.reference])).rows[0];
  if (!t || (t.state !== "pending" && !(t.state === "cancelled" && o.state === "done"))) return;
  if (o.state !== "done") {
    await tx.query("UPDATE pay_transaction SET state = $2, completed_at = now(), provider_ref = COALESCE($3, provider_ref) WHERE id = $1", [t.id, o.state, o.providerRef ?? null]);
    return;
  }
  if (o.amount !== undefined && Number(o.amount) !== Number(t.amount)) {
    await tx.query("UPDATE pay_transaction SET state = 'failed', error = $2, completed_at = now() WHERE id = $1", [t.id, `The service reported ${o.amount}, expected ${t.amount}.`]);
    return;
  }
  await tx.query("UPDATE pay_transaction SET state = 'paid', completed_at = now(), provider_ref = COALESCE($2, provider_ref) WHERE id = $1", [t.id, o.providerRef ?? null]);
  await bookTx(tx, tenantId, t);
}

interface Booking { id: string; invoice_id: string; party_id: string; amount: string; currency: string | null; journal_id: string; outlet_id: string; configured_by: string }

/** Book the payment against the invoice. If booking fails the money is still recorded as paid, with the reason, so a person can retry it. */
async function bookTx(tx: Tx, tenantId: string, t: Booking, by: Ctx = { tenantId, userId: t.configured_by }): Promise<void> {
  await tx.query("SAVEPOINT book_online_payment");
  try {
    const pay = await registerPaymentInTx(tx, by, {
      kind: "in", partyId: t.party_id, amount: t.amount, date: new Date().toISOString().slice(0, 10), journalId: t.journal_id, outletId: t.outlet_id,
      ref: `online ${t.id.slice(0, 8)}`, memo: "Paid online", allocations: [{ invoiceId: t.invoice_id, amount: t.amount }], currency: t.currency ?? undefined,
    });
    await tx.query("RELEASE SAVEPOINT book_online_payment");
    await tx.query("UPDATE pay_transaction SET state = 'done', payment_id = $2, error = NULL WHERE id = $1", [t.id, pay.id]);
  } catch (e) {
    await tx.query("ROLLBACK TO SAVEPOINT book_online_payment");
    await tx.query("UPDATE pay_transaction SET error = $2 WHERE id = $1", [t.id, `Money received but not booked: ${String((e as Error).message ?? e).slice(0, 250)}`]);
  }
}

export interface TransactionRow { id: string; invoice_id: string; invoice_number: string; party_name: string; provider: string; amount: string; currency: string | null; state: string; error: string | null; created_at: string; payment_number: string | null }

export async function listTransactions(ctx: Ctx, f: { invoiceId?: string; limit?: number } = {}): Promise<TransactionRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "payments_online.transaction", "read");
    const params: unknown[] = [];
    const w = f.invoiceId ? `WHERE t.invoice_id = $${params.push(f.invoiceId)}` : "";
    return (await tx.query(
      `SELECT t.id, t.invoice_id, i.number AS invoice_number, pa.name AS party_name, pv.code AS provider, t.amount::text, t.currency, t.state, t.error, t.created_at::text, pm.number AS payment_number
         FROM pay_transaction t JOIN invoice i ON i.id = t.invoice_id JOIN party pa ON pa.id = t.party_id JOIN pay_provider pv ON pv.id = t.provider_id LEFT JOIN payment pm ON pm.id = t.payment_id
         ${w} ORDER BY t.created_at DESC LIMIT ${Math.min(f.limit ?? 100, 500)}`, params,
    )).rows as TransactionRow[];
  });
}

/** Retry booking a payment the service confirmed but we could not book, as the signed-in person (who needs permission to register payments). */
export async function bookPaidTransaction(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "payments_online.transaction", "read");
    const t = (await tx.query("SELECT t.id, t.state, t.invoice_id, t.party_id, t.amount::text, t.currency, p.journal_id, p.outlet_id, p.configured_by FROM pay_transaction t JOIN pay_provider p ON p.id = t.provider_id WHERE t.id = $1 FOR UPDATE OF t", [id])).rows[0];
    if (!t) throw new UserError("That payment attempt isn't available.");
    if (t.state !== "paid") throw new UserError("Only a payment that was received but not booked can be booked again.");
    await bookTx(tx, ctx.tenantId, t, ctx);
    const after = (await tx.query("SELECT state, error FROM pay_transaction WHERE id = $1", [id])).rows[0];
    if (after.state !== "done") throw new UserError(String(after.error ?? "Could not book the payment."));
  });
}

/** The test service's own "pay" or "fail" button: it sends our callback the same way a real service would. */
export async function finishTestPayment(reference: string, result: "done" | "failed" | "cancelled"): Promise<boolean> {
  const r = await receiveCallback("test", { headers: new Headers(), raw: new URLSearchParams({ reference, result }).toString() });
  return r.handled;
}
