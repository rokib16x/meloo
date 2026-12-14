import { withTenant } from "@/platform/db/tx";
import type { Ctx } from "@/platform/security/authorize";
import { postedLines } from "./service";

export interface JournalItem {
  line_id: string;
  move_id: string;
  number: string;
  move_date: string;
  ref: string | null;
  account_code: string;
  account_name: string;
  party_name: string | null;
  description: string | null;
  debit: string;
  credit: string;
}

export interface JournalItemFilter { q?: string; accountId?: string; partyId?: string; from?: string; to?: string; page?: number; pageSize?: number; /** Only items of entries nobody has marked as reviewed. */ toReview?: boolean }

/** Every posted journal line across accounts, newest first (the ERP's Journal Items), with the debit and credit totals of the whole selection. */
export async function journalItems(ctx: Ctx, f: JournalItemFilter = {}): Promise<{ rows: JournalItem[]; total: number; debit: string; credit: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    const { cte, params } = await postedLines(tx, ctx);
    const p = [...params];
    const w: string[] = ["TRUE"];
    if (f.accountId) w.push(`pl.account_id = $${p.push(f.accountId)}`);
    if (f.partyId) w.push(`pl.party_id = $${p.push(f.partyId)}`);
    if (f.from) w.push(`pl.move_date >= $${p.push(f.from)}::date`);
    if (f.to) w.push(`pl.move_date <= $${p.push(f.to)}::date`);
    if (f.toReview) w.push("NOT EXISTS (SELECT 1 FROM move_review r WHERE r.move_id = pl.move_id)");
    if (f.q?.trim()) {
      const q = `$${p.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(pl.number ILIKE ${q} OR pl.ref ILIKE ${q} OR pl.description ILIKE ${q} OR a.name ILIKE ${q} OR a.code ILIKE ${q} OR party.name ILIKE ${q})`);
    }
    const size = Math.min(f.pageSize ?? 50, 200);
    const from = `FROM pl JOIN account a ON a.id = pl.account_id LEFT JOIN party ON party.id = pl.party_id WHERE ${w.join(" AND ")}`;
    const rows = await tx.query(
      `WITH ${cte} SELECT pl.id AS line_id, pl.move_id, pl.number, pl.move_date::text AS move_date, pl.ref, a.code AS account_code, a.name AS account_name, party.name AS party_name, pl.description, pl.debit::text AS debit, pl.credit::text AS credit
         ${from} ORDER BY pl.move_date DESC, pl.number DESC, pl.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      p,
    );
    const tot = await tx.query(`WITH ${cte} SELECT count(*)::int AS n, COALESCE(sum(pl.debit), 0)::numeric(20,2)::text AS d, COALESCE(sum(pl.credit), 0)::numeric(20,2)::text AS c ${from}`, p);
    return { rows: rows.rows as JournalItem[], total: tot.rows[0].n, debit: tot.rows[0].d, credit: tot.rows[0].c };
  });
}

export interface ExecutiveSummary {
  /** Balances today. */
  cash: string;
  receivable: string;
  payable: string;
  /** Income, expenses and profit for this month and this year to date. */
  month: { income: string; expense: string; profit: string };
  year: { income: string; expense: string; profit: string };
}

/** The numbers on one page: cash, what customers owe, what is owed to suppliers, and income, expenses and profit for the month and the year. */
export async function executiveSummary(ctx: Ctx): Promise<ExecutiveSummary> {
  return withTenant(ctx.tenantId, async (tx) => {
    const { cte, params } = await postedLines(tx, ctx);
    const r = await tx.query(
      `WITH ${cte}
       SELECT COALESCE(sum(pl.debit - pl.credit) FILTER (WHERE a.subtype IN ('bank', 'cash')), 0)::numeric(20,2)::text AS cash,
              COALESCE(sum(pl.debit - pl.credit) FILTER (WHERE a.subtype = 'receivable'), 0)::numeric(20,2)::text AS receivable,
              COALESCE(sum(pl.credit - pl.debit) FILTER (WHERE a.subtype = 'payable'), 0)::numeric(20,2)::text AS payable,
              COALESCE(sum(pl.credit - pl.debit) FILTER (WHERE a.type = 'income' AND pl.move_date >= date_trunc('month', current_date)), 0)::numeric(20,2)::text AS m_income,
              COALESCE(sum(pl.debit - pl.credit) FILTER (WHERE a.type = 'expense' AND pl.move_date >= date_trunc('month', current_date)), 0)::numeric(20,2)::text AS m_expense,
              COALESCE(sum(pl.credit - pl.debit) FILTER (WHERE a.type = 'income' AND pl.move_date >= date_trunc('year', current_date)), 0)::numeric(20,2)::text AS y_income,
              COALESCE(sum(pl.debit - pl.credit) FILTER (WHERE a.type = 'expense' AND pl.move_date >= date_trunc('year', current_date)), 0)::numeric(20,2)::text AS y_expense,
              (COALESCE(sum(pl.credit - pl.debit) FILTER (WHERE a.type = 'income' AND pl.move_date >= date_trunc('month', current_date)), 0) - COALESCE(sum(pl.debit - pl.credit) FILTER (WHERE a.type = 'expense' AND pl.move_date >= date_trunc('month', current_date)), 0))::numeric(20,2)::text AS m_profit,
              (COALESCE(sum(pl.credit - pl.debit) FILTER (WHERE a.type = 'income' AND pl.move_date >= date_trunc('year', current_date)), 0) - COALESCE(sum(pl.debit - pl.credit) FILTER (WHERE a.type = 'expense' AND pl.move_date >= date_trunc('year', current_date)), 0))::numeric(20,2)::text AS y_profit
         FROM pl JOIN account a ON a.id = pl.account_id`,
      params,
    );
    const x = r.rows[0];
    return { cash: x.cash, receivable: x.receivable, payable: x.payable, month: { income: x.m_income, expense: x.m_expense, profit: x.m_profit }, year: { income: x.y_income, expense: x.y_expense, profit: x.y_profit } };
  });
}
