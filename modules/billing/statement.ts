import { withTenant } from "@/platform/db/tx";
import { check, isoDate } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { renderMail } from "@/platform/mail/templates";
import { queueMail } from "@/platform/mail/outbox";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { z } from "zod";
import { catalogue } from "../index";
import { agedBalances } from "./service";

const INVOICE = "billing.invoice";
const PAYMENT = "billing.payment";

/** Payments on the customer's side: money received, and refunds paid back to them. */
const CUSTOMER_PAYMENT = `COALESCE(p.partner_type, CASE p.kind WHEN 'in' THEN 'customer' ELSE 'supplier' END) = 'customer'`;

export interface StatementRow { date: string; number: string; type: "Invoice" | "Credit note" | "Payment" | "Refund"; description: string | null; debit: string; credit: string; balance: string }
export interface Statement {
  party: { id: string; name: string; email: string | null };
  from: string;
  to: string;
  /** Everything in the company's currency. */
  opening: string;
  rows: StatementRow[];
  closing: string;
  /** Part of what is owed today that is past its due date. */
  overdue: string;
}

const periodInput = z.object({ from: isoDate, to: isoDate }).refine((p) => p.from <= p.to, "The start date can't be after the end date.");

/**
 * A customer's account over a period: what they owed at the start, each invoice, credit note and payment with the running balance,
 * and what they owe at the end. Amounts are in the company's currency; every sum and running balance is worked out in the database.
 */
export async function customerStatement(ctx: Ctx, partyId: string, period: { from: string; to: string }): Promise<Statement> {
  const p = check(periodInput, period, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, INVOICE, "read");
    await assertCan(tx, ctx, catalogue, PAYMENT, "read");
    const party = (await tx.query("SELECT id, name, email FROM party WHERE id = $1 AND is_customer", [partyId])).rows[0];
    if (!party) throw new UserError("That customer doesn't exist.");
    const inv = await scopedWhere(tx, ctx, catalogue, INVOICE, "read", 4);
    const pay = await scopedWhere(tx, ctx, catalogue, PAYMENT, "read", 4 + inv.params.length);
    const r = await tx.query(
      `WITH ev AS (
         SELECT i.invoice_date AS d, i.number, CASE WHEN i.kind = 'out_invoice' THEN 'Invoice' ELSE 'Credit note' END AS type, i.ref AS description,
                CASE WHEN i.kind = 'out_invoice' THEN round(i.total * i.fx_rate, 2) ELSE 0 END AS debit,
                CASE WHEN i.kind = 'out_refund' THEN round(i.total * i.fx_rate, 2) ELSE 0 END AS credit, i.created_at
           FROM (SELECT * FROM invoice WHERE ${inv.sql}) i WHERE i.party_id = $1 AND i.status = 'posted' AND i.kind IN ('out_invoice', 'out_refund')
         UNION ALL
         SELECT p.payment_date, p.number, CASE WHEN p.kind = 'in' THEN 'Payment' ELSE 'Refund' END, p.ref,
                CASE WHEN p.kind = 'out' THEN round(p.amount * p.fx_rate, 2) ELSE 0 END, CASE WHEN p.kind = 'in' THEN round(p.amount * p.fx_rate, 2) ELSE 0 END, p.created_at
           FROM (SELECT * FROM payment WHERE ${pay.sql}) p WHERE p.party_id = $1 AND p.status = 'posted' AND ${CUSTOMER_PAYMENT}
       ), opening AS (SELECT COALESCE(sum(debit - credit), 0) AS o FROM ev WHERE d < $2::date),
       inrange AS (SELECT * FROM ev WHERE d BETWEEN $2::date AND $3::date)
       SELECT (SELECT o FROM opening)::numeric(20,2)::text AS opening, i.d::text AS date, i.number, i.type, i.description, i.debit::numeric(20,2)::text AS debit, i.credit::numeric(20,2)::text AS credit,
              ((SELECT o FROM opening) + sum(i.debit - i.credit) OVER (ORDER BY i.d, i.created_at, i.number))::numeric(20,2)::text AS balance
         FROM inrange i ORDER BY i.d, i.created_at, i.number`,
      [partyId, p.from, p.to, ...inv.params, ...pay.params],
    );
    let opening = r.rows[0]?.opening as string | undefined;
    if (opening === undefined) {
      opening = (
        await tx.query(
          `SELECT COALESCE(sum(x), 0)::numeric(20,2)::text AS o FROM (
             SELECT CASE WHEN i.kind = 'out_invoice' THEN round(i.total * i.fx_rate, 2) ELSE -round(i.total * i.fx_rate, 2) END AS x
               FROM (SELECT * FROM invoice WHERE ${inv.sql}) i WHERE i.party_id = $1 AND i.status = 'posted' AND i.kind IN ('out_invoice', 'out_refund') AND i.invoice_date < $2::date
             UNION ALL
             SELECT CASE WHEN p.kind = 'in' THEN -1 ELSE 1 END * round(p.amount * p.fx_rate, 2) FROM (SELECT * FROM payment WHERE ${pay.sql}) p WHERE p.party_id = $1 AND p.status = 'posted' AND ${CUSTOMER_PAYMENT} AND p.payment_date < $2::date
           ) q WHERE $3::date IS NOT NULL`,
          [partyId, p.from, p.to, ...inv.params, ...pay.params],
        )
      ).rows[0].o as string;
    }
    const rows: StatementRow[] = r.rows.map((x) => ({ date: x.date, number: x.number, type: x.type, description: x.description, debit: x.debit, credit: x.credit, balance: x.balance }));
    const closing = rows.length ? rows[rows.length - 1]!.balance : opening;
    const overdue = (
      await tx.query(
        `SELECT COALESCE(sum(round(d.residual * i.fx_rate, 2)), 0)::numeric(20,2)::text AS o
           FROM (SELECT * FROM invoice WHERE ${scopedInv(inv.sql, 2)}) i JOIN invoice_due_open d ON d.invoice_id = i.id
          WHERE i.party_id = $1 AND i.status = 'posted' AND i.kind = 'out_invoice' AND d.due_date < current_date AND d.residual > 0`,
        [partyId, ...inv.params],
      )
    ).rows[0].o as string;
    return { party, from: p.from, to: p.to, opening, rows, closing, overdue };
  });
}

/** The invoice scope was compiled for parameters starting at $4; the overdue query starts at $2, so shift the placeholders. */
const scopedInv = (sql: string, start: number) => sql.replace(/\$(\d+)/g, (_, n: string) => `$${Number(n) - 4 + start}`);

const money = (s: string) => s;
function asText(st: Statement): string {
  const lines = st.rows.map((r) => `  ${r.date}  ${r.type.padEnd(11)}  ${r.number.padEnd(10)}  ${(r.debit !== "0.00" ? r.debit : "-" + r.credit).padStart(12)}  ${r.balance.padStart(12)}`);
  return [`  Balance on ${st.from}: ${money(st.opening)}`, ...lines, `  Balance on ${st.to}: ${money(st.closing)}`].join("\n");
}

/** Email a customer their statement. Needs an email address on the contact. */
export async function sendStatement(ctx: Ctx, partyId: string, period: { from: string; to: string }): Promise<void> {
  const st = await customerStatement(ctx, partyId, period);
  if (!st.party.email) throw new UserError(`${st.party.name} has no email address. Add one on the contact first.`);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, INVOICE, "write");
    const mail = await renderMail(tx, "statement", { name: st.party.name, from: st.from, to: st.to, statement: asText(st), closing: st.closing, overdue: st.overdue });
    await queueMail(tx, ctx.tenantId, { to: st.party.email!, ...mail });
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'billing.statement.send','party',$3,$4)", [ctx.tenantId, ctx.userId, partyId, JSON.stringify({ from: st.from, to: st.to, closing: st.closing })]);
  });
}

/** Customers who owe something today (or have credit), with the balance and what is overdue, for the statements list. */
export async function statementCandidates(ctx: Ctx): Promise<{ party_id: string; party_name: string; email: string | null; total: string }[]> {
  const aged = await agedBalances(ctx, "receivable", new Date().toISOString().slice(0, 10));
  const ids = aged.rows.map((x) => x.party_id);
  if (!ids.length) return [];
  return withTenant(ctx.tenantId, async (tx) => {
    const emails = new Map((await tx.query("SELECT id, email FROM party WHERE id = ANY($1::uuid[])", [ids])).rows.map((x) => [x.id as string, x.email as string | null]));
    return aged.rows.filter((x) => Number(x.total) !== 0).map((x) => ({ party_id: x.party_id, party_name: x.party_name, email: emails.get(x.party_id) ?? null, total: x.total }));
  });
}

/** Send a statement to every customer who owes something and has an email address. Returns how many went out and how many had no address. */
export async function sendAllStatements(ctx: Ctx, period: { from: string; to: string }): Promise<{ sent: number; noEmail: number }> {
  let sent = 0;
  let noEmail = 0;
  for (const c of await statementCandidates(ctx)) {
    if (!c.email) { noEmail++; continue; }
    await sendStatement(ctx, c.party_id, period);
    sent++;
  }
  return { sent, noEmail };
}
