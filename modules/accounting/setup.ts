import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { check, isoDate } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, assertCanActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { postedLines } from "./service";

const ACCOUNT = "accounting.account";
const MOVE = "accounting.move";
const configure = (tx: Tx, ctx: Ctx) => assertCanActAt(tx, ctx, catalogue, ACCOUNT, "configure", null);

// ---------------------------------------------------------------- account tags

export interface AccountTag { id: string; name: string; is_active: boolean; accounts: string[] }

export async function listAccountTags(ctx: Ctx): Promise<AccountTag[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ACCOUNT, "read");
    return (await tx.query(
      `SELECT t.id, t.name, t.is_active, COALESCE(array_agg(l.account_id) FILTER (WHERE l.account_id IS NOT NULL), '{}') AS accounts
         FROM account_tag t LEFT JOIN account_tag_link l ON l.tag_id = t.id GROUP BY t.id ORDER BY t.is_active DESC, t.name`,
    )).rows;
  });
}

export async function createAccountTag(ctx: Ctx, name: string): Promise<{ id: string }> {
  const n = check(z.string().trim().min(1, "Enter a name.").max(60), name, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await configure(tx, ctx);
    const r = await tx.query("INSERT INTO account_tag (tenant_id, name) VALUES ($1, $2) RETURNING id", [ctx.tenantId, n]).catch((e: { code?: string }) => {
      if (e.code === "23505") throw new UserError("There is already a tag with that name.");
      throw e;
    });
    return { id: r.rows[0].id as string };
  });
}

export async function setAccountTagActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await configure(tx, ctx);
    if (!(await tx.query("UPDATE account_tag SET is_active = $2 WHERE id = $1", [id, active])).rowCount) throw new UserError("That tag doesn't exist.");
  });
}

/** Replace an account's tags (archived tags it already carries can stay; new ones must be active). */
export async function setAccountTags(ctx: Ctx, accountId: string, tagIds: string[]): Promise<void> {
  const ids = check(z.array(z.string().uuid()).max(30), [...new Set(tagIds)], UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await configure(tx, ctx);
    if (!(await tx.query("SELECT 1 FROM account WHERE id = $1", [accountId])).rowCount) throw new UserError("That account doesn't exist.");
    const ok = (await tx.query(
      "SELECT count(*)::int AS n FROM account_tag t WHERE t.id = ANY($1::uuid[]) AND (t.is_active OR EXISTS (SELECT 1 FROM account_tag_link l WHERE l.tag_id = t.id AND l.account_id = $2))",
      [ids, accountId],
    )).rows[0].n as number;
    if (ok !== ids.length) throw new UserError("One of the tags doesn't exist or is archived.");
    await tx.query("DELETE FROM account_tag_link WHERE account_id = $1", [accountId]);
    for (const id of ids) await tx.query("INSERT INTO account_tag_link (tenant_id, account_id, tag_id) VALUES ($1,$2,$3)", [ctx.tenantId, accountId, id]);
  });
}

// ---------------------------------------------------------------- fiscal year

export interface FiscalYearEnd { month: number; day: number }

export async function fiscalYearEndTx(tx: Tx): Promise<FiscalYearEnd> {
  const r = (await tx.query("SELECT fiscal_last_month AS month, fiscal_last_day AS day FROM accounting_company")).rows[0];
  return { month: (r?.month as number | undefined) ?? 12, day: (r?.day as number | undefined) ?? 31 };
}

export async function getFiscalYearEnd(ctx: Ctx): Promise<FiscalYearEnd> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ACCOUNT, "read");
    return fiscalYearEndTx(tx);
  });
}

/** The last day of the fiscal year, such as 30 June. Reports and the year-end close start from it. */
export async function setFiscalYearEnd(ctx: Ctx, raw: { month: number; day: number }): Promise<void> {
  const d = check(z.object({ month: z.coerce.number().int().min(1).max(12), day: z.coerce.number().int().min(1).max(31) }), raw, UserError);
  // The day must exist in that month in every year (29 February does not).
  const max = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][d.month - 1]!;
  if (d.day > max) throw new UserError(`That month has ${max} days in a year that isn't a leap year.`);
  await withTenant(ctx.tenantId, async (tx) => {
    await configure(tx, ctx);
    await tx.query(
      "INSERT INTO accounting_company (tenant_id, fiscal_last_month, fiscal_last_day) VALUES ($1,$2,$3) ON CONFLICT (tenant_id) DO UPDATE SET fiscal_last_month = EXCLUDED.fiscal_last_month, fiscal_last_day = EXCLUDED.fiscal_last_day",
      [ctx.tenantId, d.month, d.day],
    );
  });
}

/** The fiscal year that contains a date: its first and last day. */
export function fiscalYearOf(end: FiscalYearEnd, date: string): { from: string; to: string } {
  const y = Number(date.slice(0, 4));
  const pad = (n: number) => String(n).padStart(2, "0");
  const endIn = (year: number) => `${year}-${pad(end.month)}-${pad(end.day)}`;
  const to = date <= endIn(y) ? endIn(y) : endIn(y + 1);
  const prevEnd = endIn(Number(to.slice(0, 4)) - 1);
  const from = new Date(Date.parse(`${prevEnd}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return { from, to };
}

/** This fiscal year for the company: its first and last day. */
export async function currentFiscalYear(ctx: Ctx, today = new Date().toISOString().slice(0, 10)): Promise<{ from: string; to: string }> {
  const end = await withTenant(ctx.tenantId, (tx) => fiscalYearEndTx(tx));
  return fiscalYearOf(end, today);
}

// ---------------------------------------------------------------- reviewing entries

/** Mark a posted entry as checked (or take the mark off). Anyone who may post at its outlet may review it. */
export async function setMoveReviewed(ctx: Ctx, moveId: string, reviewed: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const m = (await tx.query("SELECT outlet_id, status FROM move WHERE id = $1", [moveId])).rows[0];
    if (!m) throw new UserError("That entry doesn't exist.");
    await assertCanActAt(tx, ctx, catalogue, MOVE, "post", m.outlet_id);
    if (m.status !== "posted") throw new UserError("Only posted entries are reviewed.");
    if (reviewed) await tx.query("INSERT INTO move_review (tenant_id, move_id, reviewed_by) VALUES ($1,$2,$3) ON CONFLICT (move_id) DO NOTHING", [ctx.tenantId, moveId, ctx.userId]);
    else await tx.query("DELETE FROM move_review WHERE move_id = $1", [moveId]);
  });
}

export async function moveReview(ctx: Ctx, moveId: string): Promise<{ reviewed_by: string; reviewed_at: string } | null> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MOVE, "read");
    return ((await tx.query("SELECT u.name AS reviewed_by, r.reviewed_at::text FROM move_review r JOIN app_user u ON u.id = r.reviewed_by WHERE r.move_id = $1", [moveId])).rows[0] as { reviewed_by: string; reviewed_at: string } | undefined) ?? null;
  });
}

// ---------------------------------------------------------------- analytic items

export interface AnalyticItem { line_id: string; move_id: string; number: string; move_date: string; account: string; party: string | null; description: string | null; dimension: string; tag: string; share: string; amount: string }

/** Tagged ledger lines, one row per tag with its share of the line: income positive, costs negative. */
export async function analyticItems(ctx: Ctx, f: { dimensionId?: string; valueId?: string; from?: string; to?: string; page?: number; pageSize?: number } = {}): Promise<{ rows: AnalyticItem[]; total: number; amount: string }> {
  const d = check(z.object({ from: isoDate.optional(), to: isoDate.optional() }), { from: f.from || undefined, to: f.to || undefined }, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const { cte, params } = await postedLines(tx, ctx);
    const p = [...params];
    const w = ["TRUE"];
    if (f.dimensionId) w.push(`v.dimension_id = $${p.push(f.dimensionId)}::uuid`);
    if (f.valueId) w.push(`t.value_id = $${p.push(f.valueId)}::uuid`);
    if (d.from) w.push(`pl.move_date >= $${p.push(d.from)}::date`);
    if (d.to) w.push(`pl.move_date <= $${p.push(d.to)}::date`);
    const from = `FROM pl JOIN move_line_tag t ON t.line_id = pl.id JOIN analytic_value v ON v.id = t.value_id JOIN analytic_dimension dm ON dm.id = v.dimension_id
                    JOIN account a ON a.id = pl.account_id LEFT JOIN party pa ON pa.id = pl.party_id WHERE ${w.join(" AND ")}`;
    const size = Math.min(f.pageSize ?? 80, 200);
    const rows = await tx.query(
      `WITH ${cte} SELECT pl.id AS line_id, pl.move_id, pl.number, pl.move_date::text AS move_date, a.code || ' ' || a.name AS account, pa.name AS party, pl.description,
              dm.name AS dimension, v.name AS tag, t.share::text AS share, round((pl.credit - pl.debit) * t.share / 100, 2)::text AS amount
         ${from} ORDER BY pl.move_date DESC, pl.number DESC, v.name LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      p,
    );
    const tot = await tx.query(`WITH ${cte} SELECT count(*)::int AS n, COALESCE(sum(round((pl.credit - pl.debit) * t.share / 100, 2)), 0)::numeric(20,2)::text AS amount ${from}`, p);
    return { rows: rows.rows, total: tot.rows[0].n, amount: tot.rows[0].amount };
  });
}

// ---------------------------------------------------------------- cheque layouts

/** Millimetres from the leaf's top-left corner; the standard layout when not set. */
export interface ChequeLayout { dateTop: number; dateLeft: number; payeeTop: number; payeeLeft: number; wordsTop: number; wordsLeft: number; figuresTop: number; figuresLeft: number; crossing: boolean }
export const STANDARD_CHEQUE: ChequeLayout = { dateTop: 8, dateLeft: 150, payeeTop: 24, payeeLeft: 20, wordsTop: 34, wordsLeft: 20, figuresTop: 42, figuresLeft: 155, crossing: true };

const mm = z.coerce.number().min(0, "Positions are in millimetres from the top-left corner.").max(210, "Positions are in millimetres from the top-left corner.");
const layoutInput = z.object({ dateTop: mm, dateLeft: mm, payeeTop: mm, payeeLeft: mm, wordsTop: mm, wordsLeft: mm, figuresTop: mm, figuresLeft: mm, crossing: z.boolean() });

export async function chequeLayoutTx(tx: Tx, journalId: string): Promise<ChequeLayout> {
  const r = (await tx.query("SELECT cheque_layout FROM journal WHERE id = $1", [journalId])).rows[0];
  return { ...STANDARD_CHEQUE, ...((r?.cheque_layout as Partial<ChequeLayout> | null) ?? {}) };
}

export async function getChequeLayout(ctx: Ctx, journalId: string): Promise<ChequeLayout> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "accounting.journal", "read");
    return chequeLayoutTx(tx, journalId);
  });
}

/** Line a bank's cheque book up: where the date, payee, amount in words and in figures go on its leaf. Empty resets it. */
export async function setChequeLayout(ctx: Ctx, journalId: string, raw: z.input<typeof layoutInput> | null): Promise<void> {
  const d = raw ? check(layoutInput, raw, UserError) : null;
  await withTenant(ctx.tenantId, async (tx) => {
    await configure(tx, ctx);
    const j = (await tx.query("SELECT kind FROM journal WHERE id = $1", [journalId])).rows[0];
    if (!j) throw new UserError("That journal doesn't exist.");
    if (j.kind !== "bank") throw new UserError("Cheques are printed from bank journals.");
    await tx.query("UPDATE journal SET cheque_layout = $2 WHERE id = $1", [journalId, d ? JSON.stringify(d) : null]);
  });
}
