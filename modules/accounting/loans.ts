import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { check, decimal, isoDate, uuid } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, assertCanActAt, assertCanCreateAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { postSystemEntryTx, settingsTx } from "./service";

const LOAN = "accounting.loan";

export interface Loan {
  id: string; name: string; party_id: string | null; party: string | null; amount: string; rate: string; months: number;
  received_on: string; first_due: string; journal_id: string; journal: string; loan_account_id: string; loan_account: string;
  interest_account_id: string; interest_account: string; outlet_id: string; state: "draft" | "running" | "closed";
  receipt_move_id: string | null;
  /** Running and closed loans: what was paid back so far and what is still owed. */
  principal_paid: string; interest_paid: string; outstanding: string; next_due: string | null; instalments_paid: number;
}
export interface LoanLine { seq: number; due_date: string; principal: string; interest: string; payment: string; outstanding: string; move_id: string | null; move_number: string | null }

const loanInput = z.object({
  name: z.string().trim().min(1, "Give the loan a name, like Term loan from City Bank.").max(120),
  partyId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  amount: decimal({ int: 16, frac: 2, min: "positive", message: "Enter the amount borrowed (up to 2 decimals)." }),
  rate: z.string().trim().regex(/^\d{1,2}(\.\d{1,4})?$/, "Enter the yearly interest rate as a percentage like 9.5 (0 for none)."),
  months: z.coerce.number().int("Enter the number of months.").min(1, "A loan runs at least one month.").max(480, "A loan can run up to 40 years."),
  receivedOn: isoDate,
  firstDue: isoDate,
  journalId: uuid("Choose the bank or cash journal the money goes through."),
  loanAccountId: uuid("Choose the loan account."),
  interestAccountId: uuid("Choose the interest account."),
  outletId: uuid("Choose the outlet."),
});

async function moneyAccountTx(tx: Tx, journalId: string): Promise<{ code: string; account: string }> {
  const j = (await tx.query("SELECT code, kind, default_account_id FROM journal WHERE id = $1 AND is_active", [journalId])).rows[0];
  if (!j || (j.kind !== "bank" && j.kind !== "cash")) throw new UserError("Choose a bank or cash journal.");
  const s = await settingsTx(tx);
  const account = (j.default_account_id as string | null) ?? (j.kind === "bank" ? s.bank : s.cash);
  if (!account) throw new UserError("The bank or cash account isn't set. Check Accounting settings.");
  return { code: j.code as string, account };
}

/** The repayment schedule: equal monthly payments (interest on what is still owed, the rest off the loan); the last one clears it. */
async function scheduleTx(tx: Tx, amount: string, rate: string, months: number, firstDue: string): Promise<Omit<LoanLine, "move_id" | "move_number">[]> {
  const r = await tx.query(
    `WITH RECURSIVE k AS (SELECT $1::numeric AS amt, $2::numeric / 1200 AS r, $3::int AS n),
          pay AS (SELECT CASE WHEN r = 0 THEN round(amt / n, 2) ELSE round(amt * r / (1 - power(1 + r, -n)), 2) END AS p FROM k),
          s AS (
            SELECT 1 AS seq, k.amt AS before, round(k.amt * k.r, 2) AS interest,
                   CASE WHEN k.n = 1 THEN k.amt ELSE LEAST(pay.p - round(k.amt * k.r, 2), k.amt) END AS principal
              FROM k, pay
            UNION ALL
            SELECT s.seq + 1, s.before - s.principal, round((s.before - s.principal) * k.r, 2),
                   CASE WHEN s.seq + 1 = k.n THEN s.before - s.principal ELSE LEAST(pay.p - round((s.before - s.principal) * k.r, 2), s.before - s.principal) END
              FROM s, k, pay WHERE s.seq < k.n
          )
     SELECT seq, ($4::date + (seq - 1) * interval '1 month')::date::text AS due_date, principal::numeric(20,2)::text AS principal, interest::numeric(20,2)::text AS interest,
            (principal + interest)::numeric(20,2)::text AS payment, (before - principal)::numeric(20,2)::text AS outstanding
       FROM s ORDER BY seq`,
    [amount, rate, months, firstDue],
  );
  return r.rows;
}

/** What the schedule would be, for the form, before anything is saved. */
export async function previewLoanSchedule(ctx: Ctx, raw: { amount: string; rate: string; months: number; firstDue: string }) {
  const d = check(loanInput.pick({ amount: true, rate: true, months: true, firstDue: true }), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LOAN, "read");
    return scheduleTx(tx, d.amount, d.rate, d.months, d.firstDue);
  });
}

const SELECT = `
  SELECT l.id, l.name, l.party_id, p.name AS party, l.amount::text, l.rate::text, l.months, l.received_on::text, l.first_due::text,
         l.journal_id, j.name AS journal, l.loan_account_id, la.code || ' ' || la.name AS loan_account, l.interest_account_id,
         ia.code || ' ' || ia.name AS interest_account, l.outlet_id, l.state, l.receipt_move_id,
         COALESCE((SELECT sum(x.principal) FROM loan_line x JOIN loan_payment y ON y.loan_id = x.loan_id AND y.seq = x.seq WHERE x.loan_id = l.id), 0)::numeric(20,2)::text AS principal_paid,
         COALESCE((SELECT sum(x.interest) FROM loan_line x JOIN loan_payment y ON y.loan_id = x.loan_id AND y.seq = x.seq WHERE x.loan_id = l.id), 0)::numeric(20,2)::text AS interest_paid,
         (l.amount - COALESCE((SELECT sum(x.principal) FROM loan_line x JOIN loan_payment y ON y.loan_id = x.loan_id AND y.seq = x.seq WHERE x.loan_id = l.id), 0))::numeric(20,2)::text AS outstanding,
         (SELECT min(x.due_date)::text FROM loan_line x WHERE x.loan_id = l.id AND NOT EXISTS (SELECT 1 FROM loan_payment y WHERE y.loan_id = x.loan_id AND y.seq = x.seq)) AS next_due,
         (SELECT count(*)::int FROM loan_payment y WHERE y.loan_id = l.id) AS instalments_paid
    FROM loan l LEFT JOIN party p ON p.id = l.party_id JOIN journal j ON j.id = l.journal_id
    JOIN account la ON la.id = l.loan_account_id JOIN account ia ON ia.id = l.interest_account_id`;

export async function listLoans(ctx: Ctx): Promise<Loan[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LOAN, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, LOAN, "read", 1);
    return (await tx.query(`${SELECT} WHERE l.id IN (SELECT id FROM loan WHERE ${scope.sql}) ORDER BY l.state = 'closed', l.received_on DESC, l.name`, scope.params)).rows;
  });
}

/** Totals of confirmed loans the person can see, added up in the database. */
export async function loanTotals(ctx: Ctx): Promise<{ amount: string; interest_paid: string; outstanding: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LOAN, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, LOAN, "read", 1);
    return (await tx.query(
      `SELECT COALESCE(sum(x.amount::numeric), 0)::numeric(20,2)::text AS amount, COALESCE(sum(x.interest_paid::numeric), 0)::numeric(20,2)::text AS interest_paid,
              COALESCE(sum(x.outstanding::numeric), 0)::numeric(20,2)::text AS outstanding
         FROM (${SELECT} WHERE l.state <> 'draft' AND l.id IN (SELECT id FROM loan WHERE ${scope.sql})) x`,
      scope.params,
    )).rows[0];
  });
}

export async function getLoan(ctx: Ctx, id: string): Promise<Loan & { lines: LoanLine[] }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LOAN, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, LOAN, "read", 2);
    const loan = (await tx.query(`${SELECT} WHERE l.id = $1 AND l.id IN (SELECT id FROM loan WHERE ${scope.sql})`, [id, ...scope.params])).rows[0] as Loan | undefined;
    if (!loan) throw new UserError("That loan doesn't exist or you can't see it.");
    const lines = loan.state === "draft"
      ? (await scheduleTx(tx, loan.amount, loan.rate, loan.months, loan.first_due)).map((x) => ({ ...x, move_id: null, move_number: null }))
      : (await tx.query(
          `SELECT x.seq, x.due_date::text, x.principal::text, x.interest::text, (x.principal + x.interest)::numeric(20,2)::text AS payment, x.outstanding::text, y.move_id, m.number AS move_number
             FROM loan_line x LEFT JOIN loan_payment y ON y.loan_id = x.loan_id AND y.seq = x.seq LEFT JOIN move m ON m.id = y.move_id
            WHERE x.loan_id = $1 ORDER BY x.seq`,
          [id],
        )).rows;
    return { ...loan, lines };
  });
}

async function checkAccountsTx(tx: Tx, loanAccount: string, interestAccount: string): Promise<void> {
  const r = (await tx.query("SELECT id, type, is_active FROM account WHERE id = ANY($1::uuid[])", [[loanAccount, interestAccount]])).rows;
  const la = r.find((x) => x.id === loanAccount);
  const ia = r.find((x) => x.id === interestAccount);
  if (!la || !la.is_active || la.type !== "liability") throw new UserError("Choose a liability account for the loan.");
  if (!ia || !ia.is_active || ia.type !== "expense") throw new UserError("Choose an expense account for the interest.");
}

/** A loan in draft: its schedule can be checked before it is confirmed. */
export async function saveLoan(ctx: Ctx, raw: z.input<typeof loanInput> & { id?: string }): Promise<{ id: string }> {
  const d = check(loanInput, raw, UserError);
  if (d.firstDue <= d.receivedOn) throw new UserError("The first instalment falls due after the money is received.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanCreateAt(tx, ctx, catalogue, LOAN, d.outletId);
    await checkAccountsTx(tx, d.loanAccountId, d.interestAccountId);
    await moneyAccountTx(tx, d.journalId);
    const vals = [d.name, d.partyId ?? null, d.amount, d.rate, d.months, d.receivedOn, d.firstDue, d.journalId, d.loanAccountId, d.interestAccountId, d.outletId];
    if (raw.id) {
      const cur = (await tx.query("SELECT state, outlet_id FROM loan WHERE id = $1", [raw.id])).rows[0];
      if (!cur) throw new UserError("That loan doesn't exist.");
      await assertCanActAt(tx, ctx, catalogue, LOAN, "write", cur.outlet_id);
      if (cur.state !== "draft") throw new UserError("A confirmed loan can't be changed.");
      await tx.query(
        `UPDATE loan SET name = $2, party_id = $3, amount = $4, rate = $5, months = $6, received_on = $7, first_due = $8, journal_id = $9, loan_account_id = $10, interest_account_id = $11, outlet_id = $12 WHERE id = $1`,
        [raw.id, ...vals],
      );
      return { id: raw.id };
    }
    const r = await tx.query(
      `INSERT INTO loan (tenant_id, name, party_id, amount, rate, months, received_on, first_due, journal_id, loan_account_id, interest_account_id, outlet_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [ctx.tenantId, ...vals, ctx.userId],
    );
    return { id: r.rows[0].id as string };
  });
}

export async function deleteDraftLoan(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const cur = (await tx.query("SELECT state, outlet_id FROM loan WHERE id = $1", [id])).rows[0];
    if (!cur) throw new UserError("That loan doesn't exist.");
    await assertCanActAt(tx, ctx, catalogue, LOAN, "delete", cur.outlet_id);
    if (cur.state !== "draft") throw new UserError("A confirmed loan can't be deleted.");
    await tx.query("DELETE FROM loan WHERE id = $1", [id]);
  });
}

/**
 * Confirm a loan: its schedule is written and can no longer change. With `bookReceipt`, the money received is booked too
 * (bank or cash in, loan account up), dated the day it arrived; leave it off when the receipt is already in the books.
 */
export async function confirmLoan(ctx: Ctx, id: string, opts: { bookReceipt?: boolean } = {}): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const loan = (await tx.query("SELECT * FROM loan WHERE id = $1", [id])).rows[0];
    if (!loan) throw new UserError("That loan doesn't exist.");
    await assertCanActAt(tx, ctx, catalogue, LOAN, "write", loan.outlet_id);
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`loan:${id}`]);
    if (loan.state !== "draft") throw new UserError("This loan is already confirmed.");
    const lines = await scheduleTx(tx, loan.amount, loan.rate, loan.months, loan.first_due);
    for (const l of lines) {
      await tx.query("INSERT INTO loan_line (tenant_id, loan_id, seq, due_date, principal, interest, outstanding) VALUES ($1,$2,$3,$4,$5,$6,$7)", [ctx.tenantId, id, l.seq, l.due_date, l.principal, l.interest, l.outstanding]);
    }
    let receipt: string | null = null;
    if (opts.bookReceipt) {
      const m = await moneyAccountTx(tx, loan.journal_id);
      const entry = await postSystemEntryTx(tx, ctx, {
        journalCode: m.code,
        outletId: loan.outlet_id,
        date: loan.received_on,
        ref: loan.name,
        narration: `Loan received: ${loan.name}`,
        sourceType: "loan",
        sourceId: id,
        lines: [{ accountId: m.account, debit: loan.amount, description: loan.name }, { accountId: loan.loan_account_id, partyId: loan.party_id ?? undefined, credit: loan.amount, description: loan.name }],
      });
      receipt = entry.id;
    }
    await tx.query("UPDATE loan SET state = 'running', receipt_move_id = $2 WHERE id = $1", [id, receipt]);
  });
}

/**
 * Pay the next instalment, or every instalment due up to a date: each books the principal off the loan account and the
 * interest to its expense, against the bank or cash account, on its due date. The last one closes the loan.
 */
export async function payLoanInstalments(ctx: Ctx, id: string, opts: { upTo?: string } = {}): Promise<{ paid: number }> {
  const upTo = opts.upTo ? check(isoDate, opts.upTo, UserError) : undefined;
  return withTenant(ctx.tenantId, async (tx) => {
    const loan = (await tx.query("SELECT * FROM loan WHERE id = $1", [id])).rows[0];
    if (!loan) throw new UserError("That loan doesn't exist.");
    await assertCanActAt(tx, ctx, catalogue, LOAN, "pay", loan.outlet_id);
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`loan:${id}`]);
    if (loan.state === "draft") throw new UserError("Confirm the loan first.");
    if (loan.state === "closed") throw new UserError("This loan is paid off.");
    const open = (await tx.query(
      `SELECT x.seq, x.due_date::text AS due_date, x.principal::text AS principal, x.interest::text AS interest, (x.principal + x.interest)::numeric(20,2)::text AS payment
         FROM loan_line x WHERE x.loan_id = $1 AND NOT EXISTS (SELECT 1 FROM loan_payment y WHERE y.loan_id = x.loan_id AND y.seq = x.seq)
        ORDER BY x.seq`,
      [id],
    )).rows;
    const due = upTo ? open.filter((x) => x.due_date <= upTo) : open.slice(0, 1);
    if (!due.length) throw new UserError(upTo ? `No instalment falls due on or before ${upTo}.` : "Every instalment is paid.");
    const m = await moneyAccountTx(tx, loan.journal_id);
    for (const x of due) {
      const lines = [
        ...(Number(x.principal) > 0 ? [{ accountId: loan.loan_account_id as string, partyId: loan.party_id ?? undefined, debit: x.principal as string, description: `${loan.name} principal ${x.seq}` }] : []),
        ...(Number(x.interest) > 0 ? [{ accountId: loan.interest_account_id as string, debit: x.interest as string, description: `${loan.name} interest ${x.seq}` }] : []),
        { accountId: m.account, credit: x.payment as string, description: `${loan.name} instalment ${x.seq}` },
      ];
      const entry = await postSystemEntryTx(tx, ctx, {
        journalCode: m.code, outletId: loan.outlet_id, date: x.due_date, ref: `${loan.name} ${x.seq}/${loan.months}`,
        narration: `Loan instalment ${x.seq} of ${loan.months}: ${loan.name}`, sourceType: "loan", sourceId: id, lines,
      });
      await tx.query("INSERT INTO loan_payment (tenant_id, loan_id, seq, move_id, paid_by) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, id, x.seq, entry.id, ctx.userId]);
    }
    if (due.length === open.length) await tx.query("UPDATE loan SET state = 'closed' WHERE id = $1", [id]);
    return { paid: due.length };
  });
}
