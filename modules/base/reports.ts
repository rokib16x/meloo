import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { check } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { defineJob } from "@/platform/jobs";
import { queueMail } from "@/platform/mail/outbox";
import { can, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { overdueCustomers } from "../billing/service";
import { reorderReport } from "../inventory/service";

export const REPORTS = {
  sales: { label: "Sales summary", about: "What was sold since the last email (invoices and till sales you may see).", module: ["billing", "pos"] },
  overdue: { label: "Overdue customers", about: "Customers with invoices past their due date.", module: ["billing"] },
  low_stock: { label: "Low stock", about: "Products below their reorder point.", module: ["inventory"] },
} as const;
type ReportKey = keyof typeof REPORTS;

export interface Subscription { id: string; report: ReportKey; frequency: "daily" | "weekly"; is_active: boolean; last_sent_at: string | null }

export async function subscribe(ctx: Ctx, input: { report: string; frequency: string }): Promise<void> {
  const d = check(z.object({ report: z.enum(["sales", "overdue", "low_stock"]), frequency: z.enum(["daily", "weekly"]) }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    const on = new Set((await tx.query("SELECT module FROM module_state WHERE state = 'installed'")).rows.map((r) => r.module as string));
    if (!REPORTS[d.report].module.some((m) => on.has(m))) throw new UserError("That report needs an app that isn't installed.");
    await tx.query(
      "INSERT INTO report_subscription (tenant_id, user_id, report, frequency) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id, user_id, report) DO UPDATE SET frequency = EXCLUDED.frequency, is_active = true",
      [ctx.tenantId, ctx.userId, d.report, d.frequency],
    );
  });
}

export async function unsubscribe(ctx: Ctx, report: string): Promise<void> {
  await withTenant(ctx.tenantId, (tx) => tx.query("DELETE FROM report_subscription WHERE user_id = $1 AND report = $2", [ctx.userId, report]));
}

export async function mySubscriptions(ctx: Ctx): Promise<Subscription[]> {
  return withTenant(ctx.tenantId, async (tx) => (await tx.query("SELECT id, report, frequency, is_active, last_sent_at::text FROM report_subscription WHERE user_id = $1 ORDER BY report", [ctx.userId])).rows);
}

async function salesText(tx: Tx, ctx: Ctx, since: string): Promise<string[]> {
  const out: string[] = [];
  const on = new Set((await tx.query("SELECT module FROM module_state WHERE state = 'installed'")).rows.map((r) => r.module as string));
  if (on.has("billing") && (await can(tx, ctx, catalogue, "billing.invoice", "read"))) {
    const sc = await scopedWhere(tx, ctx, catalogue, "billing.invoice", "read", 2);
    const r = (await tx.query(`SELECT count(*)::int AS n, COALESCE(sum(round(total * fx_rate, 2)), 0)::numeric(20,2)::text AS t FROM (SELECT * FROM invoice WHERE ${sc.sql}) i WHERE kind = 'out_invoice' AND status = 'posted' AND posted_at >= $1::timestamptz`, [since, ...sc.params])).rows[0];
    out.push(`Invoices: ${r.n} for ${r.t}`);
  }
  if (on.has("pos") && (await can(tx, ctx, catalogue, "pos.order", "read"))) {
    const sc = await scopedWhere(tx, ctx, catalogue, "pos.order", "read", 2);
    const r = (await tx.query(`SELECT count(*) FILTER (WHERE kind = 'sale')::int AS n, COALESCE(sum(CASE WHEN kind = 'refund' THEN -total ELSE total END), 0)::numeric(20,2)::text AS t FROM (SELECT * FROM pos_order WHERE ${sc.sql}) o WHERE created_at >= $1::timestamptz`, [since, ...sc.params])).rows[0];
    out.push(`Till sales: ${r.n} sales, ${r.t} after refunds`);
  }
  return out;
}

/** The text of a report as one person is allowed to see it, or null when they may not see any of it. */
export async function buildReport(ctx: Ctx, report: ReportKey, since: string): Promise<string | null> {
  if (report === "overdue") {
    const rows = await overdueCustomers(ctx).catch(() => null);
    if (!rows) return null;
    return rows.length ? rows.map((r) => `${r.party_name}: ${r.overdue} overdue (${r.invoices} invoice${r.invoices === 1 ? "" : "s"}, oldest ${r.oldest_days} days)`).join("\n") : "Nobody is overdue.";
  }
  if (report === "low_stock") {
    const rows = await reorderReport(ctx).catch(() => null);
    if (!rows) return null;
    const low = rows.filter((r) => Number(r.short_by) > 0);
    return low.length ? low.map((r) => `${r.name} (${r.sku}): ${Number(r.on_hand)} on hand, minimum ${Number(r.min_qty)}${Number(r.reorder_qty) > 0 ? `, order ${Number(r.reorder_qty)}` : ""}`).join("\n") : "Nothing is below its minimum.";
  }
  const lines = await withTenant(ctx.tenantId, (tx) => salesText(tx, ctx, since));
  return lines.length ? lines.join("\n") : null;
}

/** Email every report that is due. Each goes to its subscriber, built with that person's own permissions. Returns how many were queued. */
export async function sendDueReports(tenantId: string, now = new Date()): Promise<number> {
  const due = await withTenant(tenantId, async (tx) =>
    (
      await tx.query(
        `SELECT s.id, s.user_id, s.report, s.frequency, u.email, u.name, COALESCE(s.last_sent_at, $1::timestamptz - CASE s.frequency WHEN 'daily' THEN interval '1 day' ELSE interval '7 days' END)::text AS since
           FROM report_subscription s JOIN app_user u ON u.id = s.user_id
          WHERE s.is_active AND u.is_active AND (s.last_sent_at IS NULL OR s.last_sent_at <= $1::timestamptz - CASE s.frequency WHEN 'daily' THEN interval '23 hours' ELSE interval '6 days 23 hours' END)`,
        [now.toISOString()],
      )
    ).rows,
  );
  let sent = 0;
  for (const s of due) {
    const ctx: Ctx = { tenantId, userId: s.user_id };
    const text = await buildReport(ctx, s.report as ReportKey, s.since).catch(() => null);
    await withTenant(tenantId, async (tx) => {
      if (text !== null) {
        await queueMail(tx, tenantId, { to: s.email, subject: `${REPORTS[s.report as ReportKey].label} · ${now.toISOString().slice(0, 10)}`, text: `Hello ${s.name},\n\n${text}\n\nYou get this ${s.frequency}. Change it under your account in Meloo.\n` });
        sent++;
      }
      await tx.query("UPDATE report_subscription SET last_sent_at = $2 WHERE id = $1", [s.id, now.toISOString()]);
    });
  }
  return sent;
}

defineJob({ type: "reports.send", everySeconds: 60 * 60, handler: async ({ tenantId }) => void (await sendDueReports(tenantId)) });
