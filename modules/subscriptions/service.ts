import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withAdmin, withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, isoDate, percent, quantity, uuid } from "@/platform/data/validate";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { rootOutletId } from "@/platform/org/outlets";
import { assertCan, assertCanActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { postInvoiceTx, saveInvoiceTx } from "../billing/service";

const SUB = "subscriptions.subscription";
const PLAN = "subscriptions.plan";
const REASON = "subscriptions.close_reason";

export interface Plan { id: string; name: string; interval_count: number; interval_unit: "week" | "month" | "year"; is_active: boolean }
export interface Subscription {
  id: string; number: string; customer_id: string; plan_id: string; state: "draft" | "active" | "paused" | "closed"; start_date: string; next_invoice_date: string; end_date: string | null;
  auto_post: boolean; terms_days: number; closed_at: string | null; close_reason: string | null; close_reason_id: string | null; last_error: string | null; created_by: string; created_at: string; updated_at: string;
}
export interface SubLine { id: string; product_id: string | null; description: string; qty: string; unit_price: string; tax_rate: string; line_total: string }
export interface SubscriptionRow extends Subscription { customer_name: string; plan_name: string; interval_count: number; interval_unit: Plan["interval_unit"]; amount: string; mrr: string; invoices: number }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("That name is already used.");
  if (pgCode(err) === "23503") throw new UserError("That is still used by subscriptions. Switch it off instead.");
  throw err;
};
const optDate = z.union([isoDate, z.literal(""), z.null()]).transform((v) => v || null).optional();

// ---------------------------------------------------------------- plans

export const listPlans = (ctx: Ctx, includeInactive = false) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PLAN, "read");
    return (await tx.query("SELECT id, name, interval_count, interval_unit, is_active FROM sub_plan WHERE ($1::boolean OR is_active) ORDER BY interval_unit, interval_count, name", [includeInactive])).rows as Plan[];
  });

export async function savePlan(ctx: Ctx, input: { id?: string; name: string; intervalCount?: number; intervalUnit?: Plan["interval_unit"]; isActive?: boolean }): Promise<Plan> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a name.").max(60), intervalCount: z.number().int().min(1, "Every how many?").max(60).optional(), intervalUnit: z.enum(["week", "month", "year"]).optional(), isActive: z.boolean().optional() }), input, UserError);
  return withTenant(ctx.tenantId, (tx) => {
    const vals: Record<string, unknown> = { name: d.name };
    if (d.intervalCount) vals.interval_count = d.intervalCount;
    if (d.intervalUnit) vals.interval_unit = d.intervalUnit;
    if (d.isActive !== undefined) vals.is_active = d.isActive;
    return d.id ? updateRow<Plan>(tx, ctx, catalogue, PLAN, d.id, vals) : insertRow<Plan>(tx, ctx, catalogue, PLAN, vals);
  }).catch(friendly);
}
export const deletePlan = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, PLAN, id)).catch(friendly);

// ---------------------------------------------------------------- subscriptions

const lineInput = z.object({ productId: z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional(), description: z.string().trim().min(1, "Describe each line.").max(300), qty: quantity, unitPrice: decimal({ int: 14, frac: 4, message: "Enter a price like 500.00." }), taxRate: percent.default("0") });
const subInput = z.object({
  customerId: uuid("Choose the customer."),
  planId: uuid("Choose how often to bill."),
  startDate: isoDate,
  endDate: optDate,
  autoPost: z.boolean().optional(),
  termsDays: z.number().int().min(0).max(365).optional(),
  lines: z.array(lineInput).min(1, "Add at least one line.").max(50),
});
export type SubscriptionInput = z.input<typeof subInput>;

async function writeLines(tx: Tx, ctx: Ctx, id: string, lines: z.output<typeof lineInput>[]): Promise<void> {
  await tx.query("DELETE FROM sub_line WHERE subscription_id = $1", [id]);
  for (const [i, l] of lines.entries()) {
    await tx.query("INSERT INTO sub_line (tenant_id, subscription_id, seq, product_id, description, qty, unit_price, tax_rate) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [ctx.tenantId, id, i + 1, l.productId ?? null, l.description, l.qty, l.unitPrice, l.taxRate]);
  }
}

export async function createSubscription(ctx: Ctx, raw: SubscriptionInput): Promise<Subscription> {
  const d = check(subInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cust = (await tx.query("SELECT is_customer, is_active, name FROM party WHERE id = $1", [d.customerId])).rows[0];
    if (!cust?.is_customer) throw new UserError("Choose a contact who is marked as a customer.");
    if (!cust.is_active) throw new UserError(`${cust.name} is inactive.`);
    const plan = (await tx.query("SELECT is_active FROM sub_plan WHERE id = $1", [d.planId])).rows[0];
    if (!plan?.is_active) throw new UserError("That billing plan isn't available.");
    const sub = await insertRow<Subscription>(tx, ctx, catalogue, SUB, {
      number: await nextNumber(tx, ctx.tenantId, "subscriptions.subscription", "SUB"), customer_id: d.customerId, plan_id: d.planId, start_date: d.startDate, next_invoice_date: d.startDate, end_date: d.endDate ?? null,
      auto_post: d.autoPost ?? false, terms_days: d.termsDays ?? 0, created_by: ctx.userId,
    });
    await writeLines(tx, ctx, sub.id, d.lines);
    return sub;
  }).catch(friendly);
}

export async function updateSubscription(ctx: Ctx, id: string, raw: Partial<SubscriptionInput>): Promise<Subscription> {
  const d = check(subInput.partial(), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Subscription>(tx, ctx, catalogue, SUB, id);
    if (cur.state === "closed") throw new UserError("This subscription is closed.");
    if ((d.customerId || d.planId || d.startDate) && cur.state !== "draft") throw new UserError("Only a draft's customer, plan and start date can change. Close this one and start another.");
    const vals: Record<string, unknown> = {};
    if (d.customerId) vals.customer_id = d.customerId;
    if (d.planId) vals.plan_id = d.planId;
    if (d.startDate) { vals.start_date = d.startDate; vals.next_invoice_date = d.startDate; }
    if (d.endDate !== undefined) vals.end_date = d.endDate;
    if (d.autoPost !== undefined) vals.auto_post = d.autoPost;
    if (d.termsDays !== undefined) vals.terms_days = d.termsDays;
    const sub = Object.keys(vals).length ? await updateRow<Subscription>(tx, ctx, catalogue, SUB, id, vals) : cur;
    if (d.lines) await writeLines(tx, ctx, id, d.lines);
    return sub;
  }).catch(friendly);
}

async function setState(ctx: Ctx, id: string, from: Subscription["state"][], to: Subscription["state"], extra: Record<string, unknown> = {}): Promise<Subscription> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Subscription>(tx, ctx, catalogue, SUB, id);
    if (!from.includes(cur.state)) throw new UserError(`This subscription is ${cur.state}, so that isn't possible.`);
    return updateRow<Subscription>(tx, ctx, catalogue, SUB, id, { state: to, ...extra });
  });
}
export const startSubscription = (ctx: Ctx, id: string) => setState(ctx, id, ["draft"], "active", { last_error: null });
export const pauseSubscription = (ctx: Ctx, id: string) => setState(ctx, id, ["active"], "paused");
/** Periods that passed while it was paused are not billed: billing carries on from today. */
export async function resumeSubscription(ctx: Ctx, id: string): Promise<Subscription> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Subscription>(tx, ctx, catalogue, SUB, id);
    if (cur.state !== "paused") throw new UserError(`This subscription is ${cur.state}, so that isn't possible.`);
    const next = (await tx.query("SELECT GREATEST($1::date, current_date)::text AS d", [cur.next_invoice_date])).rows[0].d as string;
    return updateRow<Subscription>(tx, ctx, catalogue, SUB, id, { state: "active", next_invoice_date: next });
  });
}
/** Close a subscription. The reason can be one from the company's list (and a few words of detail), or just free text as before. */
export async function closeSubscription(ctx: Ctx, id: string, reason?: string | { reasonId?: string; detail?: string }): Promise<Subscription> {
  const r = typeof reason === "string" || reason === undefined ? { detail: reason } : reason;
  const reasonId = r.reasonId && r.reasonId !== "" ? check(uuid("Choose a reason."), r.reasonId, UserError) : undefined;
  const detail = r.detail?.trim().slice(0, 200);
  return withTenant(ctx.tenantId, async (tx) => {
    let name: string | undefined;
    if (reasonId) {
      const row = (await tx.query("SELECT name FROM sub_close_reason WHERE id = $1 AND is_active", [reasonId])).rows[0];
      if (!row) throw new UserError("That reason isn't available.");
      name = row.name as string;
    }
    const cur = await getRow<Subscription>(tx, ctx, catalogue, SUB, id);
    if (!["draft", "active", "paused"].includes(cur.state)) throw new UserError(`This subscription is ${cur.state}, so that isn't possible.`);
    return updateRow<Subscription>(tx, ctx, catalogue, SUB, id, { state: "closed", closed_at: new Date().toISOString(), close_reason_id: reasonId ?? null, close_reason: [name, detail].filter(Boolean).join(": ") || null });
  });
}

export interface CloseReason { id: string; name: string; is_active: boolean; used: number }

export const listCloseReasons = (ctx: Ctx, includeInactive = false) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, REASON, "read");
    return (await tx.query("SELECT r.id, r.name, r.is_active, (SELECT count(*)::int FROM sub_subscription s WHERE s.close_reason_id = r.id) AS used FROM sub_close_reason r WHERE ($1::boolean OR r.is_active) ORDER BY r.name", [includeInactive])).rows as CloseReason[];
  });

export async function saveCloseReason(ctx: Ctx, input: { id?: string; name: string; isActive?: boolean }): Promise<void> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a name.").max(80), isActive: z.boolean().optional() }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    const vals: Record<string, unknown> = { name: d.name };
    if (d.isActive !== undefined) vals.is_active = d.isActive;
    if (d.id) await updateRow(tx, ctx, catalogue, REASON, d.id, vals);
    else await insertRow(tx, ctx, catalogue, REASON, vals);
  }).catch(friendly);
}

export const deleteCloseReason = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, REASON, id)).catch(friendly);

export interface ChurnRow { key: string; label: string; closed: number; mrr_lost: string; share_pct: string }
export interface ChurnMonth { month: string; new_subscriptions: number; new_mrr: string; closed_subscriptions: number; closed_mrr: string; net_mrr: string }

/** Who left and why: closed subscriptions per reason with the monthly revenue they took away. `days` limits to recent closings. */
export async function churnByReason(ctx: Ctx, f: { days?: number } = {}): Promise<ChurnRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SUB, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, SUB, "read");
    const params: unknown[] = [...scope.params];
    const recent = f.days ? `AND s.closed_at > now() - make_interval(days => $${params.push(f.days)}::int)` : "";
    const rows = (await tx.query(
      `WITH c AS (
         SELECT COALESCE(r.name, CASE WHEN s.close_reason IS NULL THEN '-' ELSE 'Other' END) AS label, round(${MRR}, 2) AS mrr
           FROM (SELECT * FROM sub_subscription WHERE ${scope.sql}) s JOIN sub_plan p ON p.id = s.plan_id LEFT JOIN sub_close_reason r ON r.id = s.close_reason_id
          WHERE s.state = 'closed' AND s.start_date IS NOT NULL ${recent}
       )
       SELECT label AS key, label, count(*)::int AS closed, COALESCE(sum(mrr), 0)::numeric(20,2)::text AS mrr_lost,
              round(100 * COALESCE(sum(mrr), 0) / NULLIF((SELECT sum(mrr) FROM c), 0), 0)::text AS share_pct
         FROM c GROUP BY label ORDER BY sum(mrr) DESC, count(*) DESC, label`,
      params,
    )).rows as ChurnRow[];
    return rows;
  });
}

/** Recurring revenue gained and lost per month: subscriptions that started against those that closed (a draft that never started counts for neither). */
export async function churnByMonth(ctx: Ctx, f: { months?: number } = {}): Promise<ChurnMonth[]> {
  const n = Math.min(Math.max(f.months ?? 12, 1), 36);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SUB, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, SUB, "read");
    const params: unknown[] = [...scope.params, n];
    return (await tx.query(
      `WITH months AS (SELECT date_trunc('month', current_date - make_interval(months => g))::date AS m FROM generate_series(0, $${params.length}::int - 1) g),
            s AS (SELECT s.*, round(${MRR}, 2) AS mrr FROM (SELECT * FROM sub_subscription WHERE ${scope.sql}) s JOIN sub_plan p ON p.id = s.plan_id WHERE s.state <> 'draft' OR s.closed_at IS NOT NULL)
       SELECT to_char(months.m, 'YYYY-MM') AS month,
              count(s.id) FILTER (WHERE date_trunc('month', s.start_date) = months.m)::int AS new_subscriptions,
              COALESCE(sum(s.mrr) FILTER (WHERE date_trunc('month', s.start_date) = months.m), 0)::numeric(20,2)::text AS new_mrr,
              count(s.id) FILTER (WHERE s.state = 'closed' AND date_trunc('month', s.closed_at) = months.m)::int AS closed_subscriptions,
              COALESCE(sum(s.mrr) FILTER (WHERE s.state = 'closed' AND date_trunc('month', s.closed_at) = months.m), 0)::numeric(20,2)::text AS closed_mrr,
              (COALESCE(sum(s.mrr) FILTER (WHERE date_trunc('month', s.start_date) = months.m), 0) - COALESCE(sum(s.mrr) FILTER (WHERE s.state = 'closed' AND date_trunc('month', s.closed_at) = months.m), 0))::numeric(20,2)::text AS net_mrr
         FROM months LEFT JOIN s ON true GROUP BY months.m ORDER BY months.m DESC`,
      params,
    )).rows as ChurnMonth[];
  });
}
export async function deleteSubscription(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Subscription>(tx, ctx, catalogue, SUB, id);
    if (cur.state !== "draft") throw new UserError("Only a draft can be deleted. Close the others.");
    await deleteRow(tx, ctx, catalogue, SUB, id);
  });
}

// ---------------------------------------------------------------- billing

/** Draft (and, if asked, post) the invoice for the next period, then move to the period after. Runs inside the caller's transaction. */
async function billNextPeriodTx(tx: Tx, ctx: Ctx, id: string): Promise<{ invoiceId: string; periodFrom: string; periodTo: string }> {
  const s = await getRow<Subscription>(tx, ctx, catalogue, SUB, id);
  const plan = (await tx.query("SELECT interval_count, interval_unit FROM sub_plan WHERE id = $1", [s.plan_id])).rows[0] as { interval_count: number; interval_unit: string };
  const span = (await tx.query(
    `SELECT $1::date::text AS f, (($1::date + (CASE $3 WHEN 'week' THEN make_interval(weeks => $2) WHEN 'month' THEN make_interval(months => $2) ELSE make_interval(years => $2) END))::date - 1)::text AS t,
            ($1::date + (CASE $3 WHEN 'week' THEN make_interval(weeks => $2) WHEN 'month' THEN make_interval(months => $2) ELSE make_interval(years => $2) END))::date::text AS next`,
    [s.next_invoice_date, plan.interval_count, plan.interval_unit],
  )).rows[0] as { f: string; t: string; next: string };
  const lines = (await tx.query("SELECT product_id, description, qty::text, unit_price::text, tax_rate::text FROM sub_line WHERE subscription_id = $1 ORDER BY seq", [id])).rows;
  const inv = await saveInvoiceTx(tx, ctx, {
    kind: "out_invoice", outletId: await rootOutletId(tx), partyId: s.customer_id, invoiceDate: new Date().toISOString().slice(0, 10), termsDays: s.terms_days,
    ref: `${s.number} ${span.f} to ${span.t}`, sourceType: "subscription", sourceId: id,
    lines: lines.map((l) => ({ productId: l.product_id as string | null, description: `${l.description as string} (${span.f} to ${span.t})`, qty: l.qty as string, unitPrice: l.unit_price as string, taxRate: l.tax_rate as string })),
  });
  // One row per period makes billing the same period twice impossible, even with two workers.
  await tx.query("INSERT INTO sub_invoice (tenant_id, subscription_id, period_from, period_to, invoice_id) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, id, span.f, span.t, inv.id]);
  const ended = s.end_date !== null && span.next > s.end_date;
  await tx.query(
    "UPDATE sub_subscription SET next_invoice_date = $2, last_error = NULL, state = CASE WHEN $3::boolean THEN 'closed' ELSE state END, closed_at = CASE WHEN $3::boolean THEN now() ELSE closed_at END, close_reason = CASE WHEN $3::boolean THEN 'Reached its end date' ELSE close_reason END, updated_at = now() WHERE id = $1",
    [id, span.next, ended],
  );
  if (s.auto_post) await postInvoiceTx(tx, ctx, inv.id);
  return { invoiceId: inv.id, periodFrom: span.f, periodTo: span.t };
}

/** Bill the next period now, whatever the date. For a manager who wants to invoice early or fix a missed period. */
export async function billSubscriptionNow(ctx: Ctx, id: string): Promise<{ invoiceId: string; periodFrom: string; periodTo: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, SUB, "bill", null);
    const s = await getRow<Subscription>(tx, ctx, catalogue, SUB, id);
    if (s.state !== "active") throw new UserError("Only an active subscription can be billed.");
    return billNextPeriodTx(tx, ctx, id);
  }).catch(friendly);
}

/**
 * Every subscription that is due: bill each missed period (at most twelve in one run) on behalf of the person who set it up.
 * One that fails is left as it is with the reason kept on it, and the others carry on.
 */
export async function runDueSubscriptions(tenantId: string, today = new Date().toISOString().slice(0, 10)): Promise<{ invoices: number; failed: number }> {
  const due = await withTenant(tenantId, async (tx) => (await tx.query("SELECT id, created_by FROM sub_subscription WHERE state = 'active' AND next_invoice_date <= $1::date ORDER BY next_invoice_date, number", [today])).rows as { id: string; created_by: string }[]);
  let invoices = 0;
  let failed = 0;
  for (const s of due) {
    const ctx: Ctx = { tenantId, userId: s.created_by };
    try {
      for (let i = 0; i < 12; i++) {
        const more = await withTenant(tenantId, async (tx) => {
          const cur = (await tx.query("SELECT state, next_invoice_date <= $2::date AS due FROM sub_subscription WHERE id = $1 FOR UPDATE", [s.id, today])).rows[0];
          if (!cur || cur.state !== "active" || !cur.due) return false;
          await billNextPeriodTx(tx, ctx, s.id);
          return true;
        });
        if (!more) break;
        invoices++;
      }
    } catch (e) {
      failed++;
      const msg = e instanceof UserError ? e.message : "Something went wrong while billing this subscription.";
      await withTenant(tenantId, (tx) => tx.query("UPDATE sub_subscription SET last_error = $2 WHERE id = $1", [s.id, msg.slice(0, 300)]));
    }
  }
  return { invoices, failed };
}

/** Every company with Subscriptions switched on, for the daily job. */
export async function tenantsWithSubscriptions(): Promise<string[]> {
  return withAdmin(async (tx) => (await tx.query("SELECT tenant_id FROM module_state WHERE module = 'subscriptions' AND state = 'installed'")).rows.map((r) => r.tenant_id as string));
}

// ---------------------------------------------------------------- reading

const MRR = `COALESCE((SELECT sum(l.line_total) FROM sub_line l WHERE l.subscription_id = s.id), 0)
  * CASE p.interval_unit WHEN 'week' THEN 52.0 / 12 / p.interval_count WHEN 'month' THEN 1.0 / p.interval_count ELSE 1.0 / 12 / p.interval_count END`;

export interface SubFilter { id?: string; q?: string; states?: Subscription["state"][]; customerId?: string; due?: boolean; failing?: boolean; page?: number; pageSize?: number }

export async function listSubscriptions(ctx: Ctx, f: SubFilter = {}): Promise<{ rows: SubscriptionRow[]; total: number; mrr: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SUB, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, SUB, "read");
    const params: unknown[] = [...scope.params];
    const w = ["TRUE"];
    if (f.id) w.push(`s.id = $${params.push(f.id)}`);
    if (f.states?.length) w.push(`s.state = ANY($${params.push(f.states)}::text[])`);
    if (f.customerId) w.push(`s.customer_id = $${params.push(f.customerId)}`);
    if (f.due) w.push("s.state = 'active' AND s.next_invoice_date <= current_date");
    if (f.failing) w.push("s.last_error IS NOT NULL");
    if (f.q?.trim()) {
      const q = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(s.number ILIKE ${q} OR c.name ILIKE ${q} OR p.name ILIKE ${q})`);
    }
    const size = Math.min(f.pageSize ?? 25, 200);
    const src = `(SELECT * FROM sub_subscription WHERE ${scope.sql}) s JOIN party c ON c.id = s.customer_id JOIN sub_plan p ON p.id = s.plan_id`;
    const rows = await tx.query(
      `SELECT s.id, s.number, s.customer_id, s.plan_id, s.state, s.start_date::text, s.next_invoice_date::text, s.end_date::text, s.auto_post, s.terms_days, s.closed_at::text, s.close_reason, s.close_reason_id, s.last_error, s.created_by, s.created_at::text, s.updated_at::text,
              c.name AS customer_name, p.name AS plan_name, p.interval_count, p.interval_unit,
              COALESCE((SELECT sum(l.line_total) FROM sub_line l WHERE l.subscription_id = s.id), 0)::numeric(20,2)::text AS amount,
              round(${MRR}, 2)::text AS mrr, (SELECT count(*)::int FROM sub_invoice i WHERE i.subscription_id = s.id) AS invoices
         FROM ${src} WHERE ${w.join(" AND ")} ORDER BY (s.state = 'active') DESC, s.next_invoice_date, s.number LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const tot = await tx.query(`SELECT count(*)::int AS n, COALESCE(sum(round(${MRR}, 2)) FILTER (WHERE s.state = 'active'), 0)::numeric(20,2)::text AS mrr FROM ${src} WHERE ${w.join(" AND ")}`, params);
    return { rows: rows.rows as SubscriptionRow[], total: tot.rows[0].n, mrr: tot.rows[0].mrr };
  });
}

export async function getSubscription(ctx: Ctx, id: string): Promise<SubscriptionRow & { lines: SubLine[]; billed: { period_from: string; period_to: string; invoice_id: string; number: string | null }[] }> {
  const row = (await listSubscriptions(ctx, { id, pageSize: 1 })).rows[0];
  if (!row) throw new UserError("That subscription doesn't exist.");
  return withTenant(ctx.tenantId, async (tx) => {
    const lines = await tx.query("SELECT id, product_id, description, qty::text, unit_price::text, tax_rate::text, line_total::text FROM sub_line WHERE subscription_id = $1 ORDER BY seq", [id]);
    const billed = await tx.query("SELECT b.period_from::text, b.period_to::text, b.invoice_id, i.number FROM sub_invoice b JOIN invoice i ON i.id = b.invoice_id WHERE b.subscription_id = $1 ORDER BY b.period_from DESC", [id]);
    return { ...row, lines: lines.rows as SubLine[], billed: billed.rows };
  });
}

export interface SubStats { active: number; mrr: string; newThisMonth: number; closedThisMonth: number; due: number; failing: number }
/** Recurring revenue (every active subscription turned into a monthly amount), what is new and gone this month, and what is due to be billed. */
export async function subscriptionStats(ctx: Ctx): Promise<SubStats> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SUB, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, SUB, "read");
    const r = await tx.query(
      `SELECT count(*) FILTER (WHERE s.state = 'active')::int AS active, COALESCE(sum(round(${MRR}, 2)) FILTER (WHERE s.state = 'active'), 0)::numeric(20,2)::text AS mrr,
              count(*) FILTER (WHERE s.start_date >= date_trunc('month', current_date) AND s.state <> 'draft')::int AS new_n, count(*) FILTER (WHERE s.closed_at >= date_trunc('month', now()))::int AS closed_n,
              count(*) FILTER (WHERE s.state = 'active' AND s.next_invoice_date <= current_date)::int AS due, count(*) FILTER (WHERE s.last_error IS NOT NULL AND s.state = 'active')::int AS failing
         FROM (SELECT * FROM sub_subscription WHERE ${scope.sql}) s JOIN sub_plan p ON p.id = s.plan_id`,
      scope.params,
    );
    const x = r.rows[0];
    return { active: x.active, mrr: x.mrr, newThisMonth: x.new_n, closedThisMonth: x.closed_n, due: x.due, failing: x.failing };
  });
}
