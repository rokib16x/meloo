import { withTenant } from "@/platform/db/tx";
import { can, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { overdueCustomers } from "../billing/service";
import { reorderReport } from "../inventory/service";

export interface Figure { key: string; label: string; value: string; href: string; tone?: "bad" | "warn" }

/**
 * A few numbers for the home page, each shown only if the app is on and the person may see what it counts.
 * One figure failing never hides the others.
 */
export async function overviewFor(ctx: Ctx): Promise<Figure[]> {
  const month = new Date().toISOString().slice(0, 7) + "-01";
  const on = await withTenant(ctx.tenantId, async (tx) => new Set((await tx.query("SELECT module FROM module_state WHERE state = 'installed'")).rows.map((r) => r.module as string)));
  const out: Figure[] = [];
  const tryAdd = async (f: () => Promise<Figure | null>) => {
    try {
      const v = await f();
      if (v) out.push(v);
    } catch {
      // not allowed, or the app isn't fully set up: leave the figure out
    }
  };

  if (on.has("billing")) {
    await tryAdd(() =>
      withTenant(ctx.tenantId, async (tx) => {
        if (!(await can(tx, ctx, catalogue, "billing.invoice", "read"))) return null;
        const sc = await scopedWhere(tx, ctx, catalogue, "billing.invoice", "read", 2);
        const r = (await tx.query(`SELECT COALESCE(sum(round(total * fx_rate, 2)), 0)::numeric(20,2)::text AS t FROM (SELECT * FROM invoice WHERE ${sc.sql}) i WHERE kind = 'out_invoice' AND status = 'posted' AND invoice_date >= $1::date`, [month, ...sc.params])).rows[0];
        return { key: "invoiced", label: "Invoiced this month", value: r.t, href: "/billing?type=customer" };
      }),
    );
    await tryAdd(async () => {
      const rows = await overdueCustomers(ctx);
      const total = rows.reduce((n, r) => n + Math.round(Number(r.overdue) * 100), 0) / 100;
      return { key: "overdue", label: "Overdue from customers", value: total.toFixed(2), href: "/billing/followups", tone: total > 0 ? "warn" : undefined };
    });
  }
  if (on.has("pos")) {
    await tryAdd(() =>
      withTenant(ctx.tenantId, async (tx) => {
        if (!(await can(tx, ctx, catalogue, "pos.order", "read"))) return null;
        const sc = await scopedWhere(tx, ctx, catalogue, "pos.order", "read", 2);
        const r = (await tx.query(`SELECT COALESCE(sum(CASE WHEN kind = 'refund' THEN -total ELSE total END), 0)::numeric(20,2)::text AS t FROM (SELECT * FROM pos_order WHERE ${sc.sql}) o WHERE created_at >= $1::date`, [month, ...sc.params])).rows[0];
        return { key: "till", label: "Till sales this month", value: r.t, href: "/pos" };
      }),
    );
  }
  if (on.has("inventory")) {
    await tryAdd(async () => {
      const low = (await reorderReport(ctx)).filter((r) => Number(r.short_by) > 0).length;
      return { key: "low", label: "Products low on stock", value: String(low), href: "/inventory/reorder", tone: low > 0 ? "warn" : undefined };
    });
  }
  if (on.has("purchase")) {
    await tryAdd(() =>
      withTenant(ctx.tenantId, async (tx) => {
        if (!(await can(tx, ctx, catalogue, "purchase.order", "read"))) return null;
        const sc = await scopedWhere(tx, ctx, catalogue, "purchase.order", "read");
        const r = (await tx.query(`SELECT count(*)::int AS n FROM (SELECT * FROM purchase_order WHERE ${sc.sql}) o WHERE status IN ('confirmed', 'received')`, sc.params)).rows[0];
        return { key: "po", label: "Purchase orders in progress", value: String(r.n), href: "/purchase" };
      }),
    );
  }
  return out;
}
