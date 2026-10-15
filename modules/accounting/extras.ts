import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { check, isoDate, uuid } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { defineJob } from "@/platform/jobs";
import { assertCan, assertCanActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { createPostedMoveTx, parseMoveInput, postSystemEntryTx, postedLines, saveDraftMoveTx, type MoveInput } from "./service";

const RECURRING = "accounting.recurring";
const BUDGET = "accounting.budget";
const ACCOUNT_ENTITY = "accounting.account";

// ---------------------------------------------------------------- partner ledger

export interface PartnerLedgerRow { move_date: string; number: string; account: string; description: string | null; ref: string | null; debit: string; credit: string; balance: string }

/** Everything booked against one customer or supplier on receivable and payable accounts, with a running balance. */
export async function partnerLedger(ctx: Ctx, f: { partyId: string; from?: string; to?: string }): Promise<{ opening: string; rows: PartnerLedgerRow[]; closing: string }> {
  const d = check(z.object({ partyId: uuid("Choose a customer or supplier."), from: isoDate.optional(), to: isoDate.optional() }), f, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const { cte, params } = await postedLines(tx, ctx);
    const p = [...params, d.partyId, d.from ?? null, d.to ?? null];
    const n = params.length;
    const base = `WITH ${cte} SELECT pl.*, a.code AS acode FROM pl JOIN account a ON a.id = pl.account_id AND a.subtype IN ('receivable', 'payable') WHERE pl.party_id = $${n + 1}`;
    const opening = (await tx.query(`SELECT COALESCE(sum(debit - credit), 0)::numeric(20,2)::text AS o FROM (${base} AND $${n + 2}::date IS NOT NULL AND move_date < $${n + 2}::date) x`, p.slice(0, n + 2))).rows[0].o as string;
    const rows = (
      await tx.query(
        `SELECT move_date::text, number, acode AS account, description, ref, debit::text, credit::text,
                ($${n + 4}::numeric + sum(debit - credit) OVER (ORDER BY move_date, number, id))::numeric(20,2)::text AS balance
           FROM (${base} AND ($${n + 2}::date IS NULL OR move_date >= $${n + 2}::date) AND ($${n + 3}::date IS NULL OR move_date <= $${n + 3}::date)) x
          ORDER BY move_date, number, id`,
        [...p, opening],
      )
    ).rows as PartnerLedgerRow[];
    return { opening, rows, closing: rows.length ? rows[rows.length - 1]!.balance : opening };
  });
}

// ---------------------------------------------------------------- cash flow

export interface CashFlowRow { code: string; name: string; type: string; inflow: string; outflow: string }

/**
 * Where cash came from and went to: every posted entry that touches a bank or cash account, with the money attributed to the other
 * accounts in that entry. Moves between your own bank and cash accounts are left out. Net change plus opening equals closing.
 */
export async function cashFlow(ctx: Ctx, f: { from: string; to: string }): Promise<{ rows: CashFlowRow[]; opening: string; inflow: string; outflow: string; closing: string }> {
  const d = check(z.object({ from: isoDate, to: isoDate }), f, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const { cte, params } = await postedLines(tx, ctx);
    const n = params.length;
    const p = [...params, d.from, d.to];
    const cash = `pl.account_id IN (SELECT id FROM account WHERE subtype IN ('bank', 'cash'))`;
    const r = await tx.query(
      `WITH ${cte}
       SELECT a.code, a.name, a.type,
              COALESCE(sum(greatest(c.credit - c.debit, 0)), 0)::numeric(20,2)::text AS inflow,
              COALESCE(sum(greatest(c.debit - c.credit, 0)), 0)::numeric(20,2)::text AS outflow
         FROM pl c JOIN account a ON a.id = c.account_id AND a.subtype IS DISTINCT FROM 'bank' AND a.subtype IS DISTINCT FROM 'cash'
        WHERE c.move_date BETWEEN $${n + 1} AND $${n + 2}
          AND c.move_id IN (SELECT move_id FROM pl WHERE ${cash})
        GROUP BY a.id ORDER BY a.code`,
      p,
    );
    const t = await tx.query(
      `WITH ${cte}
       SELECT COALESCE(sum(debit - credit) FILTER (WHERE move_date < $${n + 1}), 0)::numeric(20,2)::text AS opening,
              COALESCE(sum(debit - credit) FILTER (WHERE move_date <= $${n + 2}), 0)::numeric(20,2)::text AS closing
         FROM pl WHERE ${cash}`,
      p,
    );
    const sum = (k: "inflow" | "outflow") => r.rows.reduce((a, x) => a + Math.round(Number(x[k]) * 100), 0);
    return { rows: r.rows, opening: t.rows[0].opening, closing: t.rows[0].closing, inflow: (sum("inflow") / 100).toFixed(2), outflow: (sum("outflow") / 100).toFixed(2) };
  });
}

// ---------------------------------------------------------------- budgets

export interface BudgetRow { account_id: string; code: string; name: string; type: string; budget: string; actual: string; difference: string }

/** Set the budget for an account for each month from one month to another (same amount each month). */
export async function setBudget(ctx: Ctx, input: { accountId: string; fromMonth: string; toMonth: string; amount: string }): Promise<void> {
  const d = check(z.object({ accountId: uuid("Choose an account."), fromMonth: z.string().regex(/^\d{4}-\d{2}$/, "Choose the first month."), toMonth: z.string().regex(/^\d{4}-\d{2}$/, "Choose the last month."), amount: z.string().regex(/^\d{1,16}(\.\d{1,2})?$/, "Enter an amount like 5000 or 5000.50.") }), input, UserError);
  if (d.fromMonth > d.toMonth) throw new UserError("The last month can't be before the first.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BUDGET, "create");
    const acc = await tx.query("SELECT type FROM account WHERE id = $1", [d.accountId]);
    if (!acc.rows[0] || !["income", "expense"].includes(acc.rows[0].type)) throw new UserError("Budgets are for income and expense accounts.");
    const months = (await tx.query("SELECT (date_trunc('month', $1::date) + make_interval(months => g))::date::text AS m FROM generate_series(0, (extract(year FROM age($2::date, $1::date)) * 12 + extract(month FROM age($2::date, $1::date)))::int) g", [`${d.fromMonth}-01`, `${d.toMonth}-01`])).rows;
    if (months.length > 60) throw new UserError("A budget can cover at most 60 months at a time.");
    for (const m of months) {
      await tx.query("INSERT INTO budget_line (tenant_id, account_id, month, amount) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id, account_id, month) DO UPDATE SET amount = EXCLUDED.amount", [ctx.tenantId, d.accountId, m.m, d.amount]);
    }
  });
}

/** Budget against what really happened between two dates (whole months), for every account with a budget. */
export async function budgetVsActual(ctx: Ctx, f: { from: string; to: string }): Promise<BudgetRow[]> {
  const d = check(z.object({ from: isoDate, to: isoDate }), f, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BUDGET, "read");
    const { cte, params } = await postedLines(tx, ctx);
    const n = params.length;
    const r = await tx.query(
      `WITH ${cte}, b AS (
         SELECT account_id, sum(amount) AS budget FROM budget_line WHERE month >= date_trunc('month', $${n + 1}::date) AND month <= $${n + 2}::date GROUP BY account_id)
       SELECT a.id AS account_id, a.code, a.name, a.type, b.budget::numeric(20,2)::text AS budget,
              COALESCE((SELECT sum(CASE WHEN a.type = 'income' THEN pl.credit - pl.debit ELSE pl.debit - pl.credit END) FROM pl WHERE pl.source_type IS DISTINCT FROM 'year_close' AND pl.account_id = a.id AND pl.move_date >= date_trunc('month', $${n + 1}::date) AND pl.move_date <= $${n + 2}::date), 0)::numeric(20,2)::text AS actual,
              (COALESCE((SELECT sum(CASE WHEN a.type = 'income' THEN pl.credit - pl.debit ELSE pl.debit - pl.credit END) FROM pl WHERE pl.source_type IS DISTINCT FROM 'year_close' AND pl.account_id = a.id AND pl.move_date >= date_trunc('month', $${n + 1}::date) AND pl.move_date <= $${n + 2}::date), 0) - b.budget)::numeric(20,2)::text AS difference
         FROM b JOIN account a ON a.id = b.account_id ORDER BY a.type DESC, a.code`,
      [...params, d.from, d.to],
    );
    return r.rows;
  });
}

// ---------------------------------------------------------------- recurring entries

export interface RecurringRow { id: string; name: string; frequency: string; next_date: string; end_date: string | null; auto_post: boolean; is_active: boolean; last_run_on: string | null; last_error: string | null; total: string }

const recurringInput = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(80),
  journalId: uuid("Choose a journal."),
  outletId: uuid("Choose the outlet."),
  frequency: z.enum(["weekly", "monthly", "quarterly", "yearly"]),
  firstDate: isoDate,
  endDate: isoDate.optional().or(z.literal("").transform(() => undefined)),
  autoPost: z.boolean().default(false),
  lines: z.array(z.object({ accountId: uuid("Choose an account for every line."), debit: z.string().default("0"), credit: z.string().default("0"), description: z.string().max(300).optional() })).min(2, "Add at least two lines."),
});

export async function createRecurring(ctx: Ctx, input: z.input<typeof recurringInput>): Promise<void> {
  const d = check(recurringInput, input, UserError);
  const cents = (v: string) => Math.round(Number(v) * 100);
  if (d.lines.reduce((a, l) => a + cents(l.debit), 0) !== d.lines.reduce((a, l) => a + cents(l.credit), 0)) throw new UserError("Debits and credits must be equal.");
  if (d.endDate && d.endDate < d.firstDate) throw new UserError("It can't end before it starts.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RECURRING, "create");
    await tx.query(
      "INSERT INTO recurring_entry (tenant_id, name, journal_id, outlet_id, lines, frequency, next_date, end_date, auto_post, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [ctx.tenantId, d.name, d.journalId, d.outletId, JSON.stringify(d.lines), d.frequency, d.firstDate, d.endDate ?? null, d.autoPost, ctx.userId],
    );
  });
}

export async function setRecurringActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RECURRING, "write");
    await tx.query("UPDATE recurring_entry SET is_active = $2 WHERE id = $1", [id, active]);
  });
}

export async function listRecurring(ctx: Ctx): Promise<RecurringRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RECURRING, "read");
    return (
      await tx.query(
        `SELECT id, name, frequency, next_date::text, end_date::text, auto_post, is_active, last_run_on::text, last_error,
                (SELECT COALESCE(sum((l->>'debit')::numeric), 0) FROM jsonb_array_elements(lines) l)::numeric(20,2)::text AS total
           FROM recurring_entry ORDER BY is_active DESC, next_date`,
      )
    ).rows;
  });
}

const STEP: Record<string, string> = { weekly: "7 days", monthly: "1 month", quarterly: "3 months", yearly: "1 year" };

/**
 * Create the entries that are due (up to today), one per missed period. Each runs as the person who set it up, so the usual
 * permissions, period lock and numbering apply. A problem (a locked period, a closed account) is recorded on the entry and retried next time.
 */
export async function runRecurring(tenantId: string, today: string): Promise<number> {
  const due = await withTenant(tenantId, async (tx) => (await tx.query("SELECT id FROM recurring_entry WHERE is_active AND next_date <= $1::date ORDER BY next_date", [today])).rows.map((r) => r.id as string));
  let made = 0;
  for (const id of due) {
    for (let guard = 0; guard < 24; guard++) {
      const row = await withTenant(tenantId, async (tx) =>
        (await tx.query("SELECT *, next_date::text AS next_date_text FROM recurring_entry WHERE id = $1 AND is_active AND next_date <= $2::date AND (end_date IS NULL OR next_date <= end_date) FOR UPDATE", [id, today])).rows[0],
      );
      if (!row) break;
      try {
        await withTenant(tenantId, async (tx) => {
          const ctx: Ctx = { tenantId, userId: row.created_by };
          const input: MoveInput = {
            journalId: row.journal_id, outletId: row.outlet_id, date: row.next_date_text as string, ref: row.name, narration: `Recurring: ${row.name}`,
            sourceType: "recurring", sourceId: row.id, lines: row.lines,
          };
          if (row.auto_post) await createPostedMoveTx(tx, ctx, input);
          else {
            await saveDraftMoveTx(tx, ctx, parseMoveInput(input));
          }
          await tx.query(
            "UPDATE recurring_entry SET next_date = (next_date + $2::interval)::date, last_run_on = $3::date, last_error = NULL WHERE id = $1",
            [id, STEP[row.frequency], today],
          );
        });
        made++;
      } catch (e) {
        await withTenant(tenantId, (tx) => tx.query("UPDATE recurring_entry SET last_error = $2 WHERE id = $1", [id, (e as Error).message.slice(0, 300)]));
        break;
      }
    }
  }
  return made;
}

defineJob({
  type: "accounting.recurring",
  module: "accounting",
  everySeconds: 6 * 60 * 60,
  handler: async ({ tenantId }) => {
    await runRecurring(tenantId, new Date().toISOString().slice(0, 10));
  },
});


// ---------------------------------------------------------------- year-end closing

export interface YearClose { id: string; year_end: string; move_number: string | null; profit: string; closed_at: string }

export async function listYearCloses(ctx: Ctx): Promise<YearClose[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ACCOUNT_ENTITY, "read");
    return (await tx.query("SELECT c.id, c.year_end::text, m.number AS move_number, c.profit::text, c.closed_at::text FROM fiscal_close c LEFT JOIN move m ON m.id = c.move_id ORDER BY c.year_end DESC")).rows;
  });
}

/**
 * Close a financial year: one posted entry dated the last day that zeroes every income and expense account for that year and moves
 * the profit (or loss) into retained earnings. Profit and loss reports keep showing the year as it was. Optionally locks the books up to that day.
 * Needs the lock permission. A year can be closed once, and the year before must be closed first.
 */
export async function closeFiscalYear(ctx: Ctx, input: { yearEnd: string; lockBooks?: boolean }): Promise<{ moveId: string; profit: string }> {
  const d = check(z.object({ yearEnd: isoDate, lockBooks: z.boolean().default(false) }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, "accounting.move", "lock", null);
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`yearclose:${ctx.tenantId}`]);
    if (d.yearEnd > new Date().toISOString().slice(0, 10)) throw new UserError("That year hasn't ended yet.");
    const dup = await tx.query("SELECT 1 FROM fiscal_close WHERE year_end = $1", [d.yearEnd]);
    if (dup.rowCount) throw new UserError("That year is already closed.");
    const last = (await tx.query("SELECT max(year_end)::text AS d FROM fiscal_close")).rows[0].d as string | null;
    if (last && d.yearEnd <= last) throw new UserError(`The year ending ${last} is already closed; close later years only.`);
    const start = (await tx.query("SELECT COALESCE($1::date + 1, ($2::date - interval '1 year')::date + 1)::text AS s", [last, d.yearEnd])).rows[0].s as string;
    if (last) {
      const expectEnd = (await tx.query("SELECT ($1::date + interval '1 year')::date::text AS e", [last])).rows[0].e as string;
      if (d.yearEnd !== expectEnd) throw new UserError(`The next year to close ends on ${expectEnd}.`);
    }
    const { cte, params } = await postedLines(tx, ctx);
    const n = params.length;
    const rows = (
      await tx.query(
        `WITH ${cte}
         SELECT a.id, a.type, sum(pl.debit - pl.credit)::numeric(20,2) AS net
           FROM pl JOIN account a ON a.id = pl.account_id AND a.type IN ('income', 'expense')
          WHERE pl.move_date BETWEEN $${n + 1} AND $${n + 2} AND pl.source_type IS DISTINCT FROM 'year_close'
          GROUP BY a.id, a.type HAVING sum(pl.debit - pl.credit) <> 0`,
        [...params, start, d.yearEnd],
      )
    ).rows;
    const retained = (await tx.query("SELECT account_id FROM account_setting WHERE key = 'retained_earnings'")).rows[0]?.account_id as string | undefined;
    if (!retained) throw new UserError("Set the retained earnings account in Accounting settings first.");
    const root = (await tx.query("SELECT id FROM outlet WHERE parent_id IS NULL")).rows[0].id as string;
    const net = rows.reduce((a, r) => a + Math.round(Number(r.net) * 100), 0); // debit minus credit; negative is a profit
    let moveId: string | null = null;
    if (rows.length) {
      const lines = rows.map((r) => (Number(r.net) > 0 ? { accountId: r.id, credit: String(r.net) } : { accountId: r.id, debit: (-Number(r.net)).toFixed(2) }));
      if (net < 0) lines.push({ accountId: retained, credit: (-net / 100).toFixed(2) } as never);
      else if (net > 0) lines.push({ accountId: retained, debit: (net / 100).toFixed(2) } as never);
      const entry = await postSystemEntryTx(tx, ctx, { journalCode: "GEN", outletId: root, date: d.yearEnd, ref: `Year close ${d.yearEnd}`, narration: "Closing entry: profit moved to retained earnings", sourceType: "year_close", lines });
      moveId = entry.id;
    }
    await tx.query("INSERT INTO fiscal_close (tenant_id, year_end, move_id, profit, closed_by) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, d.yearEnd, moveId, (-net / 100).toFixed(2), ctx.userId]);
    if (d.lockBooks) {
      await tx.query("INSERT INTO accounting_lock (tenant_id, lock_date) VALUES ($1,$2) ON CONFLICT (tenant_id) DO UPDATE SET lock_date = greatest(accounting_lock.lock_date, EXCLUDED.lock_date)", [ctx.tenantId, d.yearEnd]);
    }
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'accounting.year_close','accounting',$3,$4)", [ctx.tenantId, ctx.userId, "year", JSON.stringify({ yearEnd: d.yearEnd, profit: (-net / 100).toFixed(2) })]);
    return { moveId: moveId ?? "", profit: (-net / 100).toFixed(2) };
  });
}
