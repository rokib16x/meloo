import { createHash } from "node:crypto";
import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { check } from "@/platform/data/validate";
import { IMPORT_MAX_ROWS, parseCsvObjects, type ImportResult } from "@/platform/csv";
import { UserError } from "@/platform/errors";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const BANK = "accounting.bank";
const LINE = "accounting.line";

export interface StatementLine { id: string; line_date: string; description: string; reference: string | null; amount: string; matched_line_id: string | null; matched_ref: string | null; matched_count: number }
export interface Candidate { line_id: string; move_date: string; number: string; description: string | null; ref: string | null; amount: string; days: number }
export interface ReconSummary { book_balance: string; statement_total: string; unmatched_statement: string; unmatched_book: string; open_lines: number }

const amountRe = /^-?\d{1,16}(\.\d{1,2})?$/;
const dateRe = /^\d{4}-\d{2}-\d{2}$/;

async function assertBankAccount(tx: import("@/platform/db/pool").Tx, accountId: string): Promise<void> {
  const r = await tx.query("SELECT subtype FROM account WHERE id = $1", [accountId]);
  if (!r.rows[0]) throw new UserError("Choose a bank account.");
  if (r.rows[0].subtype !== "bank") throw new UserError("Choose an account of type bank.");
}

/** Bank accounts to reconcile. */
export async function listBankAccounts(ctx: Ctx): Promise<{ id: string; code: string; name: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "read");
    return (await tx.query("SELECT id, code, name FROM account WHERE subtype = 'bank' AND is_active ORDER BY code")).rows;
  });
}

/**
 * Add the lines of a bank statement from CSV (columns: date, description, amount, and optionally reference; money in is positive,
 * money out negative). Importing the same file again adds nothing.
 */
export async function importStatement(ctx: Ctx, accountId: string, text: string): Promise<ImportResult> {
  const id = z.string().uuid("Choose a bank account.").parse(accountId);
  const rows = parseCsvObjects(text);
  if (rows.length > IMPORT_MAX_ROWS) throw new UserError(`Import at most ${IMPORT_MAX_ROWS} lines at a time.`);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "create");
    await assertBankAccount(tx, id);
    const result: ImportResult = { created: 0, errors: [] };
    const seen = new Map<string, number>();
    for (const [i, r] of rows.entries()) {
      const amount = (r.amount ?? "").replace(/,/g, "");
      if (!dateRe.test(r.date ?? "")) { result.errors.push(`Line ${i + 2}: use the date format YYYY-MM-DD.`); continue; }
      if (!amountRe.test(amount) || Number(amount) === 0) { result.errors.push(`Line ${i + 2}: the amount must be a number other than zero.`); continue; }
      const base = [r.date, amount, r.description ?? "", r.reference ?? ""].join("|");
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      const key = createHash("sha256").update(`${base}|${n}`).digest("hex").slice(0, 32);
      const ins = await tx.query(
        "INSERT INTO bank_statement_line (tenant_id, account_id, line_date, description, reference, amount, dedupe_key) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING",
        [ctx.tenantId, id, r.date, (r.description ?? "").slice(0, 300), r.reference?.slice(0, 100) || null, amount, key],
      );
      result.created += ins.rowCount ?? 0;
    }
    return result;
  });
}

export async function listStatementLines(ctx: Ctx, accountId: string, state: "open" | "matched"): Promise<StatementLine[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "read");
    return (
      await tx.query(
        `SELECT s.id, s.line_date::text, s.description, s.reference, s.amount::text, s.matched_line_id, m.number AS matched_ref,
                CASE WHEN s.matched_line_id IS NULL THEN 0 ELSE 1 + (SELECT count(*)::int FROM bank_match_extra x WHERE x.statement_line_id = s.id) END AS matched_count
           FROM bank_statement_line s LEFT JOIN move_line l ON l.id = s.matched_line_id LEFT JOIN move m ON m.id = l.move_id
          WHERE s.account_id = $1 AND (s.matched_line_id IS NULL) = ($2 = 'open') ORDER BY s.line_date, s.created_at LIMIT 500`,
        [accountId, state],
      )
    ).rows;
  });
}

/** Ledger lines on the account with exactly this amount, not matched yet, nearest date first. Limited to entries the person may see. */
async function candidatesTx(tx: import("@/platform/db/pool").Tx, ctx: Ctx, line: { account_id: string; amount: string; line_date: string }, limit: number): Promise<Candidate[]> {
  const scope = await scopedWhere(tx, ctx, catalogue, LINE, "read", 4);
  const r = await tx.query(
    `SELECT l.id AS line_id, m.move_date::text, m.number, l.description, m.ref, (l.debit - l.credit)::text AS amount, abs(m.move_date - $3::date)::int AS days
       FROM (SELECT * FROM move_line WHERE ${scope.sql}) l JOIN move m ON m.id = l.move_id AND m.status = 'posted'
      WHERE l.account_id = $1 AND (l.debit - l.credit) = $2::numeric
        AND NOT EXISTS (SELECT 1 FROM bank_statement_line b WHERE b.matched_line_id = l.id)
        AND NOT EXISTS (SELECT 1 FROM bank_match_extra x WHERE x.ledger_line_id = l.id)
      ORDER BY days, m.number LIMIT ${Math.floor(limit)}`,
    [line.account_id, line.amount, line.line_date, ...scope.params],
  );
  return r.rows;
}

export async function candidatesFor(ctx: Ctx, statementLineId: string): Promise<Candidate[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "read");
    const s = (await tx.query("SELECT account_id, amount::text, line_date::text FROM bank_statement_line WHERE id = $1 AND matched_line_id IS NULL", [statementLineId])).rows[0];
    return s ? candidatesTx(tx, ctx, s, 8) : [];
  });
}

export async function matchLine(ctx: Ctx, statementLineId: string, ledgerLineId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "write");
    const s = (await tx.query("SELECT account_id, amount::text, line_date::text FROM bank_statement_line WHERE id = $1 AND matched_line_id IS NULL FOR UPDATE", [statementLineId])).rows[0];
    if (!s) throw new UserError("That statement line is already matched or no longer exists.");
    const ok = (await candidatesTx(tx, ctx, s, 1000)).some((c) => c.line_id === ledgerLineId);
    if (!ok) throw new UserError("That entry doesn't match: it must be posted, on this account, for exactly the same amount, and not matched already.");
    await tx.query("UPDATE bank_statement_line SET matched_line_id = $2, matched_by = $3, matched_at = now() WHERE id = $1", [statementLineId, ledgerLineId, ctx.userId]);
  });
}

export async function unmatchLine(ctx: Ctx, statementLineId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "write");
    await tx.query("DELETE FROM bank_match_extra WHERE statement_line_id = $1", [statementLineId]);
    await tx.query("UPDATE bank_statement_line SET matched_line_id = NULL, matched_by = NULL, matched_at = NULL WHERE id = $1", [statementLineId]);
  });
}

/** Match every open statement line that has exactly one possible ledger line within 14 days. Anything unclear is left for a person. */
export async function autoMatch(ctx: Ctx, accountId: string): Promise<number> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "write");
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`bank:${accountId}`]);
    const open = (await tx.query("SELECT id, account_id, amount::text, line_date::text FROM bank_statement_line WHERE account_id = $1 AND matched_line_id IS NULL ORDER BY line_date, created_at", [accountId])).rows;
    let n = 0;
    for (const s of open) {
      const near = (await candidatesTx(tx, ctx, s, 3)).filter((c) => c.days <= 14);
      if (near.length !== 1) continue;
      await tx.query("UPDATE bank_statement_line SET matched_line_id = $2, matched_by = $3, matched_at = now() WHERE id = $1", [s.id, near[0]!.line_id, ctx.userId]);
      n++;
    }
    return n;
  });
}

export async function reconSummary(ctx: Ctx, accountId: string): Promise<ReconSummary> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, LINE, "read", 2);
    const r = await tx.query(
      `SELECT
         COALESCE((SELECT sum(l.debit - l.credit) FROM (SELECT * FROM move_line WHERE ${scope.sql}) l JOIN move m ON m.id = l.move_id AND m.status = 'posted' WHERE l.account_id = $1), 0)::numeric(20,2)::text AS book_balance,
         COALESCE((SELECT sum(amount) FROM bank_statement_line WHERE account_id = $1), 0)::numeric(20,2)::text AS statement_total,
         COALESCE((SELECT sum(amount) FROM bank_statement_line WHERE account_id = $1 AND matched_line_id IS NULL), 0)::numeric(20,2)::text AS unmatched_statement,
         COALESCE((SELECT sum(l.debit - l.credit) FROM (SELECT * FROM move_line WHERE ${scope.sql}) l JOIN move m ON m.id = l.move_id AND m.status = 'posted'
                    WHERE l.account_id = $1 AND NOT EXISTS (SELECT 1 FROM bank_statement_line b WHERE b.matched_line_id = l.id) AND NOT EXISTS (SELECT 1 FROM bank_match_extra x WHERE x.ledger_line_id = l.id)), 0)::numeric(20,2)::text AS unmatched_book,
         (SELECT count(*)::int FROM bank_statement_line WHERE account_id = $1 AND matched_line_id IS NULL) AS open_lines`,
      [accountId, ...scope.params],
    );
    return r.rows[0];
  });
}

// ---------------------------------------------------------------- several entries for one bank line

export interface BookLine { line_id: string; move_date: string; number: string; description: string | null; ref: string | null; amount: string; days: number }

/** Posted entries on the account that nothing is matched to yet, nearest to a date first (up to `limit`). */
async function openBookLinesTx(tx: import("@/platform/db/pool").Tx, ctx: Ctx, accountId: string, nearDate: string, limit: number): Promise<BookLine[]> {
  const scope = await scopedWhere(tx, ctx, catalogue, LINE, "read", 3);
  return (
    await tx.query(
      `SELECT l.id AS line_id, m.move_date::text, m.number, l.description, m.ref, (l.debit - l.credit)::text AS amount, abs(m.move_date - $2::date)::int AS days
         FROM (SELECT * FROM move_line WHERE ${scope.sql}) l JOIN move m ON m.id = l.move_id AND m.status = 'posted'
        WHERE l.account_id = $1
          AND NOT EXISTS (SELECT 1 FROM bank_statement_line b WHERE b.matched_line_id = l.id)
          AND NOT EXISTS (SELECT 1 FROM bank_match_extra x WHERE x.ledger_line_id = l.id)
        ORDER BY days, m.number LIMIT ${Math.floor(limit)}`,
      [accountId, nearDate, ...scope.params],
    )
  ).rows;
}

/** Entries on the account not yet matched, to choose from when one bank line covers several of them. */
export async function openBookLines(ctx: Ctx, accountId: string, nearDate: string): Promise<BookLine[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "read");
    return openBookLinesTx(tx, ctx, accountId, nearDate, 60);
  });
}

const cents = (v: string) => Math.round(Number(v) * 100);

/** Find a few unmatched entries (at most six, within 14 days) whose amounts add up to the bank line, if there are any. Searches the nearest 14. */
export async function suggestCombination(ctx: Ctx, statementLineId: string): Promise<BookLine[] | null> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "read");
    const s = (await tx.query("SELECT account_id, amount::text, line_date::text FROM bank_statement_line WHERE id = $1 AND matched_line_id IS NULL", [statementLineId])).rows[0];
    if (!s) return null;
    const target = cents(s.amount);
    const pool = (await openBookLinesTx(tx, ctx, s.account_id, s.line_date, 40)).filter((l) => l.days <= 14 && Math.sign(cents(l.amount)) === Math.sign(target)).slice(0, 14);
    let found: BookLine[] | null = null;
    const walk = (i: number, picked: BookLine[], sum: number) => {
      if (found) return;
      if (sum === target && picked.length >= 2) { found = [...picked]; return; }
      if (picked.length >= 6 || i >= pool.length || Math.abs(sum) > Math.abs(target)) return;
      walk(i + 1, [...picked, pool[i]!], sum + cents(pool[i]!.amount));
      walk(i + 1, picked, sum);
    };
    walk(0, [], 0);
    return found;
  });
}

/** Match one bank line to several entries that together make exactly its amount. Each entry can be used once. */
export async function matchMany(ctx: Ctx, statementLineId: string, ledgerLineIds: string[]): Promise<void> {
  const ids = [...new Set(check(z.array(z.string().uuid()).min(2, "Choose at least two entries, or match a single one.").max(20), ledgerLineIds, UserError))];
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "write");
    const s = (await tx.query("SELECT account_id, amount::text, line_date::text FROM bank_statement_line WHERE id = $1 AND matched_line_id IS NULL FOR UPDATE", [statementLineId])).rows[0];
    if (!s) throw new UserError("That statement line is already matched or no longer exists.");
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`bank:${s.account_id}`]);
    const open = new Map((await openBookLinesTx(tx, ctx, s.account_id, s.line_date, 5000)).map((l) => [l.line_id, l]));
    const chosen = ids.map((id) => open.get(id));
    if (chosen.some((c) => !c)) throw new UserError("One of those entries isn't available: it must be posted, on this account, and not matched already.");
    const sum = chosen.reduce((n, c) => n + cents(c!.amount), 0);
    if (sum !== cents(s.amount)) throw new UserError(`Those entries add up to ${(sum / 100).toFixed(2)}, but the bank line is ${s.amount}. They must match exactly.`);
    await tx.query("UPDATE bank_statement_line SET matched_line_id = $2, matched_by = $3, matched_at = now() WHERE id = $1", [statementLineId, ids[0], ctx.userId]);
    for (const id of ids.slice(1)) await tx.query("INSERT INTO bank_match_extra (tenant_id, statement_line_id, ledger_line_id) VALUES ($1,$2,$3)", [ctx.tenantId, statementLineId, id]);
  });
}
