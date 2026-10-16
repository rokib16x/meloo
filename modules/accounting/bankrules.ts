import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { check, decimal, uuid } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { postSystemEntryTx } from "./service";
import { rootOutletId } from "@/platform/org/outlets";

const BANK = "accounting.bank";

export interface BankRule {
  id: string;
  name: string;
  seq: number;
  direction: "in" | "out" | "any";
  contains: string | null;
  amount_min: string | null;
  amount_max: string | null;
  account_id: string;
  account_name: string;
  label: string | null;
  is_auto: boolean;
  is_active: boolean;
}

const money = decimal({ int: 16, frac: 2, message: "Enter an amount like 100.00 (not negative)." });
const optMoney = z.union([money, z.literal(""), z.null()]).transform((v) => (v === "" || v === null ? null : v)).optional();
const ruleInput = z.object({
  name: z.string().trim().min(1, "Give the rule a name.").max(80),
  seq: z.number().int().min(0).max(10000).default(10),
  direction: z.enum(["in", "out", "any"]).default("any"),
  contains: z.string().trim().max(100).transform((v) => v || null).nullable().optional(),
  amountMin: optMoney,
  amountMax: optMoney,
  accountId: uuid("Choose the account to book to."),
  label: z.string().trim().max(120).transform((v) => v || null).nullable().optional(),
  isAuto: z.boolean().default(false),
});
export type BankRuleInput = z.input<typeof ruleInput>;

async function assertBookable(tx: Tx, accountId: string): Promise<void> {
  const a = (await tx.query("SELECT subtype, is_active FROM account WHERE id = $1", [accountId])).rows[0];
  if (!a || !a.is_active) throw new UserError("Choose an account that is in use.");
  if (a.subtype === "bank") throw new UserError("Book to the account the money is for (a charge, an income), not to a bank account.");
}

export async function listBankRules(ctx: Ctx, includeInactive = true): Promise<BankRule[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "read");
    return (await tx.query(
      `SELECT r.id, r.name, r.seq, r.direction, r.contains, r.amount_min::text, r.amount_max::text, r.account_id, a.code || ' ' || a.name AS account_name, r.label, r.is_auto, r.is_active
         FROM bank_rule r JOIN account a ON a.id = r.account_id WHERE ($1::boolean OR r.is_active) ORDER BY r.seq, r.name`, [includeInactive])).rows;
  });
}

export async function saveBankRule(ctx: Ctx, raw: BankRuleInput): Promise<void> {
  const d = check(ruleInput, raw, UserError);
  if (!d.contains && !d.amountMin && !d.amountMax) throw new UserError("A rule needs some text to look for, or an amount range.");
  if (d.amountMin && d.amountMax && Number(d.amountMin) > Number(d.amountMax)) throw new UserError("The smallest amount can't be above the largest.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "create");
    await assertBookable(tx, d.accountId);
    await tx.query(
      "INSERT INTO bank_rule (tenant_id, name, seq, direction, contains, amount_min, amount_max, account_id, label, is_auto) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [ctx.tenantId, d.name, d.seq, d.direction, d.contains ?? null, d.amountMin ?? null, d.amountMax ?? null, d.accountId, d.label ?? null, d.isAuto],
    );
  }).catch((e) => {
    if (uniqueViolation(e)) throw new UserError("A rule with that name already exists.");
    throw e;
  });
}

export async function setBankRuleActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "write");
    await tx.query("UPDATE bank_rule SET is_active = $2 WHERE id = $1", [id, active]);
  });
}

export async function deleteBankRule(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "write");
    await tx.query("DELETE FROM bank_rule WHERE id = $1", [id]);
  });
}

type Line = { id: string; account_id: string; line_date: string; description: string; reference: string | null; amount: string };

/** The first active rule (by order, then name) that fits this statement line. */
async function matchingRuleTx(tx: Tx, line: Line, onlyAuto: boolean): Promise<{ id: string; name: string; account_id: string; label: string | null } | null> {
  const r = await tx.query(
    `SELECT r.id, r.name, r.account_id, r.label FROM bank_rule r
      WHERE r.is_active AND ($5::boolean IS FALSE OR r.is_auto)
        AND (r.direction = 'any' OR (r.direction = 'in' AND $1::numeric > 0) OR (r.direction = 'out' AND $1::numeric < 0))
        AND (r.contains IS NULL OR position(lower(r.contains) IN lower($2 || ' ' || COALESCE($3, ''))) > 0)
        AND (r.amount_min IS NULL OR abs($1::numeric) >= r.amount_min) AND (r.amount_max IS NULL OR abs($1::numeric) <= r.amount_max)
        AND r.account_id <> $4
      ORDER BY r.seq, r.name LIMIT 1`,
    [line.amount, line.description, line.reference, line.account_id, onlyAuto],
  );
  return r.rows[0] ?? null;
}

/** The rule that would book this line, if any, so the screen can offer it. */
export async function suggestedRule(ctx: Ctx, statementLineId: string): Promise<{ id: string; name: string; account_name: string } | null> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "read");
    const line = (await tx.query("SELECT id, account_id, line_date::text, description, reference, amount::text FROM bank_statement_line WHERE id = $1 AND matched_line_id IS NULL", [statementLineId])).rows[0] as Line | undefined;
    if (!line) return null;
    const rule = await matchingRuleTx(tx, line, false);
    if (!rule) return null;
    const acc = (await tx.query("SELECT code || ' ' || name AS n FROM account WHERE id = $1", [rule.account_id])).rows[0];
    return { id: rule.id, name: rule.name, account_name: acc.n };
  });
}

/** Post a statement line to an account in one step: the bank side and the chosen account, matched to the line. */
async function bookLineTx(tx: Tx, ctx: Ctx, line: Line, accountId: string, label: string | null, ruleName: string | null): Promise<void> {
  await assertBookable(tx, accountId);
  if (accountId === line.account_id) throw new UserError("Choose a different account from the bank account itself.");
  const journal = (await tx.query("SELECT code FROM journal WHERE kind = 'bank' AND is_active ORDER BY code LIMIT 1")).rows[0];
  if (!journal) throw new UserError("There is no bank journal. Ask an accounting manager to set one up.");
  const abs = (await tx.query("SELECT abs($1::numeric)::text AS a, ($1::numeric > 0) AS money_in", [line.amount])).rows[0] as { a: string; money_in: boolean };
  const text = label || line.description || "Bank statement line";
  const entry = await postSystemEntryTx(tx, ctx, {
    journalCode: journal.code, outletId: await rootOutletId(tx), date: line.line_date, ref: line.reference ?? undefined, narration: ruleName ? `${text} (rule: ${ruleName})` : text,
    sourceType: "bank_rule",
    lines: abs.money_in
      ? [{ accountId: line.account_id, debit: abs.a, description: text }, { accountId, credit: abs.a, description: text }]
      : [{ accountId, debit: abs.a, description: text }, { accountId: line.account_id, credit: abs.a, description: text }],
  });
  const bankLine = (await tx.query("SELECT id FROM move_line WHERE move_id = $1 AND account_id = $2", [entry.id, line.account_id])).rows[0];
  await tx.query("UPDATE bank_statement_line SET matched_line_id = $2, matched_by = $3, matched_at = now() WHERE id = $1 AND matched_line_id IS NULL", [line.id, bankLine.id, ctx.userId]);
  await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'bank.line.book','bank_statement_line',$3,$4)", [ctx.tenantId, ctx.userId, line.id, JSON.stringify({ accountId, entry: entry.number, rule: ruleName })]);
}

/** Book one open statement line to an account (a bank charge, interest...). Needs permission to change the bank reconciliation. */
export async function bookStatementLine(ctx: Ctx, statementLineId: string, input: { accountId: string; label?: string }): Promise<void> {
  const d = check(z.object({ accountId: uuid("Choose the account to book to."), label: z.string().trim().max(120).optional() }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "write");
    const line = (await tx.query("SELECT id, account_id, line_date::text, description, reference, amount::text FROM bank_statement_line WHERE id = $1 AND matched_line_id IS NULL FOR UPDATE", [statementLineId])).rows[0] as Line | undefined;
    if (!line) throw new UserError("That statement line is already matched or no longer exists.");
    await bookLineTx(tx, ctx, line, d.accountId, d.label || null, null);
  });
}

/** Book the suggested rule's account for one line. */
export async function bookWithRule(ctx: Ctx, statementLineId: string, ruleId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "write");
    const line = (await tx.query("SELECT id, account_id, line_date::text, description, reference, amount::text FROM bank_statement_line WHERE id = $1 AND matched_line_id IS NULL FOR UPDATE", [statementLineId])).rows[0] as Line | undefined;
    if (!line) throw new UserError("That statement line is already matched or no longer exists.");
    const rule = await matchingRuleTx(tx, line, false);
    if (!rule || rule.id !== ruleId) throw new UserError("That rule doesn't fit this line any more.");
    await bookLineTx(tx, ctx, line, rule.account_id, rule.label, rule.name);
  });
}

/** Book every open line on the account that an automatic rule fits. Returns how many were booked. */
export async function applyBankRules(ctx: Ctx, accountId: string): Promise<number> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BANK, "write");
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`bank:${accountId}`]);
    const open = (await tx.query("SELECT id, account_id, line_date::text, description, reference, amount::text FROM bank_statement_line WHERE account_id = $1 AND matched_line_id IS NULL ORDER BY line_date, created_at", [accountId])).rows as Line[];
    let n = 0;
    for (const line of open) {
      const rule = await matchingRuleTx(tx, line, true);
      if (!rule) continue;
      await bookLineTx(tx, ctx, line, rule.account_id, rule.label, rule.name);
      n++;
    }
    return n;
  });
}
