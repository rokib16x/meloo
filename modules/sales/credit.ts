import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { UserError } from "@/platform/errors";
import { assertCan, assertCanActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const ORDER = "sales.order";

/**
 * Other apps add to what a customer owes. Invoicing registers the unpaid invoices here (see sales_billing), and the provider only counts
 * for companies that have that app switched on. Sales on its own counts what was ordered and not yet invoiced.
 */
type Exposure = (tx: Tx, customerId: string) => Promise<string>;
const holder = globalThis as unknown as { __salesExposure?: { module: string; fn: Exposure }[] };
const providers = () => (holder.__salesExposure ??= []);
export function registerCreditExposure(module: string, fn: Exposure): void {
  if (!providers().some((p) => p.module === module)) providers().push({ module, fn });
}

export interface CreditStatus {
  customerId: string;
  limit: string | null;
  mode: "block" | "warn";
  /** What was confirmed and not yet invoiced. */
  orders: string;
  /** Unpaid invoices (zero without the Invoicing app). */
  receivables: string;
  exposure: string;
  /** Limit minus exposure; empty when there is no limit. */
  available: string | null;
}

async function sums(tx: Tx, customerId: string): Promise<{ orders: string; receivables: string }> {
  const o = await tx.query(
    `SELECT COALESCE(sum(round((l.qty - l.qty_invoiced) / l.qty * (l.line_subtotal + l.tax_amount), 2)), 0)::numeric(20,2)::text AS n
       FROM sales_order o JOIN sales_line l ON l.order_id = o.id WHERE o.customer_id = $1 AND o.status IN ('confirmed', 'delivered') AND NOT l.is_optional`,
    [customerId],
  );
  const on = new Set((await tx.query("SELECT module FROM module_state WHERE state = 'installed'")).rows.map((r) => r.module as string));
  let receivables = "0.00";
  for (const p of providers()) if (on.has(p.module)) receivables = (await tx.query("SELECT ($1::numeric + $2::numeric)::numeric(20,2)::text AS n", [receivables, await p.fn(tx, customerId)])).rows[0].n;
  return { orders: o.rows[0].n, receivables };
}

export async function creditStatusTx(tx: Tx, customerId: string): Promise<CreditStatus> {
  const own = (await tx.query("SELECT credit_limit::text AS l, mode FROM sales_credit WHERE customer_id = $1", [customerId])).rows[0];
  const set = (await tx.query("SELECT default_credit_limit::text AS l, credit_mode FROM sales_setting LIMIT 1")).rows[0];
  const limit = (own?.l as string | undefined) ?? (set?.l as string | null | undefined) ?? null;
  const mode = ((own?.mode as string | null | undefined) ?? (set?.credit_mode as string | undefined) ?? "block") as "block" | "warn";
  const s = await sums(tx, customerId);
  const exposure = (await tx.query("SELECT ($1::numeric + $2::numeric)::numeric(20,2)::text AS n", [s.orders, s.receivables])).rows[0].n as string;
  const available = limit === null ? null : ((await tx.query("SELECT ($1::numeric - $2::numeric)::numeric(20,2)::text AS n", [limit, exposure])).rows[0].n as string);
  return { customerId, limit, mode, orders: s.orders, receivables: s.receivables, exposure, available };
}

export async function creditStatus(ctx: Ctx, customerId: string): Promise<CreditStatus> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    return creditStatusTx(tx, customerId);
  });
}

/**
 * Called when an order is confirmed. Over the limit: block refuses, warn lets it through and returns the message for a note on the order.
 * The order being confirmed is not counted yet (it is still a draft), so its total is added here.
 */
export async function checkCreditTx(tx: Tx, customerId: string, orderTotal: string): Promise<string | null> {
  const st = await creditStatusTx(tx, customerId);
  if (st.limit === null) return null;
  const after = (await tx.query("SELECT ($1::numeric + $2::numeric)::numeric(20,2)::text AS n, ($1::numeric + $2::numeric) > $3::numeric AS over", [st.exposure, orderTotal, st.limit])).rows[0];
  if (!after.over) return null;
  const msg = `This customer would owe ${after.n} against a credit limit of ${st.limit}.`;
  if (st.mode === "block") throw new UserError(`${msg} Ask a manager to raise the limit, or get a payment first.`);
  return msg;
}

/** Customers with a limit (their own or the company's), with what they owe, the most stretched first. */
export async function creditOverview(ctx: Ctx): Promise<(CreditStatus & { customer_name: string; own: boolean })[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ORDER, "credit", null);
    const ids = (await tx.query(
      `SELECT p.id, p.name, (c.id IS NOT NULL) AS own FROM party p LEFT JOIN sales_credit c ON c.customer_id = p.id
        WHERE p.is_customer AND (c.id IS NOT NULL OR EXISTS (SELECT 1 FROM sales_order o WHERE o.customer_id = p.id AND o.status IN ('confirmed', 'delivered'))) ORDER BY p.name LIMIT 300`,
    )).rows as { id: string; name: string; own: boolean }[];
    const out: (CreditStatus & { customer_name: string; own: boolean })[] = [];
    for (const r of ids) out.push({ ...(await creditStatusTx(tx, r.id)), customer_name: r.name, own: r.own });
    return out.sort((a, b) => Number(b.exposure) - Number(a.exposure));
  });
}

export async function setCreditLimit(ctx: Ctx, input: { customerId: string; limit: string | null; mode?: "block" | "warn" | "" }): Promise<void> {
  const raw = input.limit === null || input.limit.trim() === "" ? null : input.limit.trim();
  if (raw !== null && !/^\d{1,18}(\.\d{1,2})?$/.test(raw)) throw new UserError("Enter a limit like 50000 or 50000.00.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ORDER, "credit", null);
    const cust = (await tx.query("SELECT is_customer FROM party WHERE id = $1", [input.customerId])).rows[0];
    if (!cust?.is_customer) throw new UserError("Choose a customer.");
    if (raw === null) await tx.query("DELETE FROM sales_credit WHERE customer_id = $1", [input.customerId]);
    else {
      await tx.query(
        `INSERT INTO sales_credit (tenant_id, customer_id, credit_limit, mode, updated_by) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (tenant_id, customer_id) DO UPDATE SET credit_limit = EXCLUDED.credit_limit, mode = EXCLUDED.mode, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [ctx.tenantId, input.customerId, raw, input.mode === "block" || input.mode === "warn" ? input.mode : null, ctx.userId],
      );
    }
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'sales.credit_limit',$3,$4,$5)", [ctx.tenantId, ctx.userId, "contacts.party", input.customerId, JSON.stringify({ limit: raw, mode: input.mode ?? null })]);
  });
}

export async function getCreditSettings(ctx: Ctx): Promise<{ defaultLimit: string | null; mode: "block" | "warn" }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const r = (await tx.query("SELECT default_credit_limit::text AS l, credit_mode FROM sales_setting LIMIT 1")).rows[0];
    return { defaultLimit: (r?.l as string | null) ?? null, mode: ((r?.credit_mode as string | undefined) ?? "block") as "block" | "warn" };
  });
}

export async function setCreditSettings(ctx: Ctx, input: { defaultLimit: string | null; mode: "block" | "warn" }): Promise<void> {
  const raw = input.defaultLimit === null || input.defaultLimit.trim() === "" ? null : input.defaultLimit.trim();
  if (raw !== null && !/^\d{1,18}(\.\d{1,2})?$/.test(raw)) throw new UserError("Enter a limit like 50000 or 50000.00.");
  if (input.mode !== "block" && input.mode !== "warn") throw new UserError("Choose block or warn.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ORDER, "credit", null);
    await tx.query(
      "INSERT INTO sales_setting (tenant_id, default_credit_limit, credit_mode) VALUES ($1,$2,$3) ON CONFLICT (tenant_id) DO UPDATE SET default_credit_limit = EXCLUDED.default_credit_limit, credit_mode = EXCLUDED.credit_mode",
      [ctx.tenantId, raw, input.mode],
    );
  });
}
