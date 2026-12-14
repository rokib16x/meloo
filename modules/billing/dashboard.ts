import { withTenant } from "@/platform/db/tx";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const INVOICE = "billing.invoice";

export interface MonthBar { month: string; label: string; value: number }
export interface DocCard {
  drafts: number;
  /** Posted and not fully paid. */
  open: { count: number; amount: string };
  late: { count: number; amount: string };
  /** What was posted in each of the last six months, in the company's currency (for the little chart only). */
  months: MonthBar[];
}
export interface FinanceDashboard {
  receivable: string;
  payable: string;
  sales: DocCard;
  purchases: DocCard;
  bank: { balance: string; toMatch: number } | null;
  /** VAT charged less VAT paid for the current month. */
  vatThisMonth: string;
}

async function card(tx: import("@/platform/db/pool").Tx, ctx: Ctx, kinds: string[]): Promise<DocCard> {
  const scope = await scopedWhere(tx, ctx, catalogue, INVOICE, "read", 2);
  const src = `(SELECT * FROM invoice WHERE ${scope.sql}) i`;
  const p = [kinds, ...scope.params];
  const head = (
    await tx.query(
      `SELECT count(*) FILTER (WHERE i.status = 'draft')::int AS drafts,
              count(*) FILTER (WHERE i.status = 'posted' AND d.residual > 0)::int AS open_n,
              COALESCE(sum(round(d.residual * i.fx_rate, 2)) FILTER (WHERE i.status = 'posted'), 0)::numeric(20,2)::text AS open_amount,
              count(DISTINCT i.id) FILTER (WHERE i.status = 'posted' AND d.residual > 0 AND d.due_date < current_date)::int AS late_n,
              COALESCE(sum(round(d.residual * i.fx_rate, 2)) FILTER (WHERE i.status = 'posted' AND d.due_date < current_date), 0)::numeric(20,2)::text AS late_amount
         FROM ${src} LEFT JOIN invoice_due_open d ON d.invoice_id = i.id AND i.status = 'posted' AND i.kind IN ('out_invoice', 'in_bill') WHERE i.kind = ANY($1::text[])`,
      p,
    )
  ).rows[0];
  // "open" counts invoices, not instalments. Credit left on a credit note is owed to the partner, so it is never open here.
  const openN = (await tx.query(`SELECT count(*)::int AS n FROM ${src} WHERE i.kind = ANY($1::text[]) AND i.kind IN ('out_invoice', 'in_bill') AND i.status = 'posted' AND i.total > COALESCE((SELECT sum(amount) FROM invoice_allocation a WHERE a.invoice_id = i.id OR a.refund_id = i.id), 0)`, p)).rows[0].n as number;
  const months = (
    await tx.query(
      `WITH m AS (SELECT to_char(g, 'YYYY-MM') AS month, to_char(g, 'Mon') AS label FROM generate_series(date_trunc('month', current_date) - interval '5 months', date_trunc('month', current_date), interval '1 month') g)
       SELECT m.month, m.label, COALESCE((SELECT sum(round(i.total * i.fx_rate, 2) * CASE WHEN i.kind IN ('out_refund', 'in_refund') THEN -1 ELSE 1 END) FROM ${src} WHERE i.kind = ANY($1::text[]) AND i.status = 'posted' AND to_char(i.invoice_date, 'YYYY-MM') = m.month), 0)::float8 AS value FROM m ORDER BY m.month`,
      p,
    )
  ).rows as MonthBar[];
  return { drafts: head.drafts, open: { count: openN, amount: head.open_amount }, late: { count: head.late_n, amount: head.late_amount }, months };
}

/** The accounting home: what is owed to us and by us, a card each for sales and purchases, the bank, and VAT this month. */
export async function financeDashboard(ctx: Ctx): Promise<FinanceDashboard> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, INVOICE, "read");
    const sales = await card(tx, ctx, ["out_invoice", "out_refund"]);
    const purchases = await card(tx, ctx, ["in_bill", "in_refund"]);
    const scope = await scopedWhere(tx, ctx, catalogue, INVOICE, "read", 1);
    const bal = (
      await tx.query(
        `SELECT COALESCE(sum(round((i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation a WHERE a.invoice_id = i.id OR a.refund_id = i.id), 0)) * i.fx_rate, 2)) FILTER (WHERE i.kind = 'out_invoice'), 0)::numeric(20,2)::text AS receivable,
                COALESCE(sum(round((i.total - COALESCE((SELECT sum(amount) FROM invoice_allocation a WHERE a.invoice_id = i.id OR a.refund_id = i.id), 0)) * i.fx_rate, 2)) FILTER (WHERE i.kind = 'in_bill'), 0)::numeric(20,2)::text AS payable
           FROM (SELECT * FROM invoice WHERE ${scope.sql}) i WHERE i.status = 'posted'`,
        scope.params,
      )
    ).rows[0];
    const bank = await tx.query(
      `SELECT COALESCE(sum(l.debit - l.credit), 0)::numeric(20,2)::text AS balance,
              (SELECT count(*)::int FROM bank_statement_line s WHERE s.matched_line_id IS NULL) AS to_match
         FROM move_line l JOIN move m ON m.id = l.move_id AND m.status = 'posted' JOIN account a ON a.id = l.account_id WHERE a.subtype = 'bank'`,
    ).catch(() => null);
    const vat = (
      await tx.query(
        `SELECT (COALESCE(sum(CASE WHEN i.kind IN ('out_invoice') THEN round(i.tax_total * i.fx_rate, 2) WHEN i.kind = 'out_refund' THEN -round(i.tax_total * i.fx_rate, 2) ELSE 0 END), 0)
               - COALESCE(sum(CASE WHEN i.kind = 'in_bill' THEN round(i.tax_total * i.fx_rate, 2) WHEN i.kind = 'in_refund' THEN -round(i.tax_total * i.fx_rate, 2) ELSE 0 END), 0))::numeric(20,2)::text AS net
           FROM (SELECT * FROM invoice WHERE ${scope.sql}) i WHERE i.status = 'posted' AND date_trunc('month', COALESCE(i.accounting_date, i.invoice_date)) = date_trunc('month', current_date)`,
        scope.params,
      )
    ).rows[0].net as string;
    return { receivable: bal.receivable, payable: bal.payable, sales, purchases, bank: bank ? { balance: bank.rows[0].balance, toMatch: bank.rows[0].to_match } : null, vatThisMonth: vat };
  });
}
