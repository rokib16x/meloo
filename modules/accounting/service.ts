import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { getRow, insertRow, listRows, updateRow, deleteRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, isoDate, uuid } from "@/platform/data/validate";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, assertCanCreateAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import type { AccountSubtype, AccountType } from "./chart";

const MOVE = "accounting.move";
const LINE = "accounting.line";
const ACCOUNT = "accounting.account";

export interface Account {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  subtype: AccountSubtype | null;
  is_active: boolean;
}
export interface Journal {
  id: string;
  code: string;
  name: string;
  kind: "sales" | "purchase" | "bank" | "cash" | "general";
  is_active: boolean;
  /** Bank and cash journals: the account the money moves through; null means the company's bank or cash account. */
  default_account_id: string | null;
  /** The bank account number, for bank journals. */
  bank_account: string | null;
  /** Bank journals: where this bank's cheque leaf wants each field, in millimetres (null: the standard layout). */
  cheque_layout?: Record<string, number | boolean> | null;
}
export interface Dimension {
  id: string;
  key: string;
  name: string;
  values: { id: string; code: string; name: string; is_active: boolean }[];
}
export interface Move {
  id: string;
  outlet_id: string;
  journal_id: string;
  number: string | null;
  status: "draft" | "posted";
  move_date: string;
  ref: string | null;
  narration: string | null;
  source_type: string | null;
  source_id: string | null;
  reverses_move_id: string | null;
  created_by: string;
  posted_at: string | null;
}
export interface MoveLineView {
  id: string;
  seq: number;
  outlet_id: string;
  account_id: string;
  account_code: string;
  account_name: string;
  party_id: string | null;
  party_name: string | null;
  description: string | null;
  debit: string;
  credit: string;
  due_date: string | null;
  tags: { dimension_id: string; dimension: string; value_id: string; value: string; share: string }[];
}
export interface MoveView extends Move {
  journal_code: string;
  lines: MoveLineView[];
  total_debit: string;
  total_credit: string;
}

// ---------------------------------------------------------------- errors

/** Turn the ledger's database refusals into messages an accountant understands. */
export function mapLedgerError(err: unknown): never {
  const msg = String((err as Error)?.message ?? "");
  if (pgCode(err) === "23514") {
    if (msg.includes("not balanced")) throw new UserError("The entry doesn't balance: total debits must equal total credits.");
    if (msg.includes("at least two lines")) throw new UserError("An entry needs at least two lines.");
    if (msg.includes("is locked")) throw new UserError(`The books are closed for that date (${msg.match(/up to (\S+)/)?.[1] ?? ""}). Use a later date.`);
    if (msg.includes("customer or supplier")) throw new UserError("Lines on receivable or payable accounts need a customer or supplier.");
    if (msg.includes("inactive")) throw new UserError("An account on this entry is switched off.");
    if (msg.includes("posted entry cannot be changed")) throw new UserError("Posted entries can't be changed. Reverse the entry instead.");
    if (msg.includes("not a draft")) throw new UserError("Posted entries can't be changed. Reverse the entry instead.");
    if (msg.includes("only drafts")) throw new UserError("Posted entries can't be deleted. Reverse the entry instead.");
  }
  if (uniqueViolation(err)?.includes("reversed_once")) throw new UserError("That entry has already been reversed.");
  if (pgCode(err) === "23503") throw new UserError("Check the accounts, customers and tags: one of them doesn't exist or doesn't belong together.");
  throw err;
}

const money = decimal({ int: 16, frac: 2, message: "Enter an amount like 1250.50 (up to 2 decimals, not negative)." });

// ---------------------------------------------------------------- chart, journals, tags, settings

export const listAccounts = (ctx: Ctx, includeInactive = false) =>
  withTenant(ctx.tenantId, (tx) => listAccountsTx(tx, ctx, includeInactive));

export const listAccountsTx = (tx: Tx, ctx: Ctx, includeInactive = false) =>
  listRows<Account>(tx, ctx, catalogue, ACCOUNT, { where: includeInactive ? {} : { is_active: true }, orderBy: "code", limit: 500 }).then((r) => r.rows);

const accountInput = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9.-]{1,12}$/, "Use a short code of letters, digits, dot or dash."),
  name: z.string().trim().min(1, "Enter a name.").max(120),
  type: z.enum(["asset", "liability", "equity", "income", "expense"]),
  subtype: z.enum(["receivable", "payable", "bank", "cash", "tax", "stock", "fixed", "other"]).nullable().optional().or(z.literal("").transform(() => null)),
});

export async function createAccount(ctx: Ctx, input: z.input<typeof accountInput>): Promise<Account> {
  const d = check(accountInput, input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ACCOUNT, "configure", null);
    const r = await tx.query("INSERT INTO account (tenant_id, code, name, type, subtype) VALUES ($1,$2,$3,$4,$5) RETURNING id, code, name, type, subtype, is_active", [ctx.tenantId, d.code, d.name, d.type, d.subtype ?? null]);
    return r.rows[0] as Account;
  }).catch((e) => {
    if (uniqueViolation(e) !== null) throw new UserError("An account with this code already exists.");
    throw e;
  });
}

export async function updateAccount(ctx: Ctx, id: string, patch: { name?: string; isActive?: boolean }): Promise<void> {
  if (patch.name !== undefined && !patch.name.trim()) throw new UserError("Enter a name.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ACCOUNT, "configure", null);
    const r = await tx.query("UPDATE account SET name = COALESCE($2, name), is_active = COALESCE($3, is_active) WHERE id = $1", [id, patch.name?.trim() ?? null, patch.isActive ?? null]);
    if (r.rowCount !== 1) throw new UserError("That account no longer exists.");
  });
}

/** Active journals, for pickers; pass includeArchived for the configuration list. */
export const listJournals = (ctx: Ctx, opts: { includeArchived?: boolean } = {}) =>
  withTenant(ctx.tenantId, (tx) =>
    listRows<Journal>(tx, ctx, catalogue, "accounting.journal", { where: opts.includeArchived ? {} : { is_active: true }, orderBy: "code", limit: 200 }),
  ).then((r) => r.rows);

/** The journals the system books to by code (invoices, bills, stock, till sales, payroll, closing); they can be renamed but not archived. */
const SYSTEM_JOURNALS = ["SAL", "PUR", "BNK", "CSH", "GEN", "POS", "STK"];

const journalExtras = {
  defaultAccountId: z.string().uuid().nullable().optional().or(z.literal("").transform(() => null)),
  bankAccount: z.string().trim().max(60).optional().transform((v) => v || null),
};
const JOURNAL_COLS = "id, code, name, kind, is_active, default_account_id, bank_account";

/** A bank or cash journal's own account must be an active bank (or cash) account; other journals take none. */
async function checkJournalAccount(tx: Tx, kind: Journal["kind"], accountId: string | null | undefined, code?: string): Promise<void> {
  if (!accountId) return;
  if (kind === "general") throw new UserError("Miscellaneous journals don't have an account of their own.");
  // Invoices and bills post to SAL and PUR; other sales journals (the point of sale) take their accounts from where they come from.
  if ((kind === "sales" || kind === "purchase") && code !== undefined && code !== "SAL" && code !== "PUR") throw new UserError("Only the main sales and purchase journals (SAL, PUR) use a default account.");
  const a = (await tx.query("SELECT type, subtype, is_active FROM account WHERE id = $1", [accountId])).rows[0];
  if (!a || !a.is_active) throw new UserError("That account doesn't exist or is archived.");
  // Bank and cash journals post money to their account; sales and purchase journals use theirs for invoice lines that name none.
  if (kind === "sales" && a.type !== "income") throw new UserError("Choose an income account for a sales journal.");
  if (kind === "purchase" && a.type !== "expense") throw new UserError("Choose an expense account for a purchase journal.");
  if ((kind === "bank" || kind === "cash") && a.subtype !== kind) throw new UserError(kind === "bank" ? "Choose an account of type bank." : "Choose an account of type cash.");
}

export async function createJournal(
  ctx: Ctx,
  input: { code: string; name: string; kind: Journal["kind"]; defaultAccountId?: string | null; bankAccount?: string },
): Promise<Journal> {
  const d = check(
    z.object({
      code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,8}$/, "Use 2 to 8 letters or digits."),
      name: z.string().trim().min(1, "Enter a name."),
      kind: z.enum(["sales", "purchase", "bank", "cash", "general"]),
      ...journalExtras,
    }),
    input,
    UserError,
  );
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ACCOUNT, "configure", null);
    await checkJournalAccount(tx, d.kind, d.defaultAccountId, d.code);
    const r = await tx.query(
      `INSERT INTO journal (tenant_id, code, name, kind, default_account_id, bank_account) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${JOURNAL_COLS}`,
      [ctx.tenantId, d.code, d.name, d.kind, d.defaultAccountId ?? null, d.kind === "bank" ? d.bankAccount : null],
    );
    return r.rows[0] as Journal;
  }).catch((e) => {
    if (uniqueViolation(e) !== null) throw new UserError("A journal with this code already exists.");
    throw e;
  });
}

/** Rename a journal, change its account or bank number, or archive it. Its code and kind stay, because entries are numbered by them. */
export async function updateJournal(ctx: Ctx, id: string, input: { name?: string; defaultAccountId?: string | null; bankAccount?: string; isActive?: boolean }): Promise<Journal> {
  const d = check(z.object({ name: z.string().trim().min(1, "Enter a name.").optional(), isActive: z.boolean().optional(), ...journalExtras }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ACCOUNT, "configure", null);
    const j = (await tx.query("SELECT code, kind FROM journal WHERE id = $1", [id])).rows[0] as { code: string; kind: Journal["kind"] } | undefined;
    if (!j) throw new UserError("That journal no longer exists.");
    if (d.isActive === false && SYSTEM_JOURNALS.includes(j.code)) throw new UserError("This journal is used by the system for automatic entries, so it can't be archived. You can rename it.");
    await checkJournalAccount(tx, j.kind, d.defaultAccountId, j.code);
    const r = await tx.query(
      `UPDATE journal SET name = COALESCE($2, name), is_active = COALESCE($3, is_active),
              default_account_id = CASE WHEN $4::boolean THEN $5::uuid ELSE default_account_id END,
              bank_account = CASE WHEN $6::boolean THEN $7 ELSE bank_account END
        WHERE id = $1 RETURNING ${JOURNAL_COLS}`,
      [id, d.name ?? null, d.isActive ?? null, input.defaultAccountId !== undefined, d.defaultAccountId ?? null, input.bankAccount !== undefined, j.kind === "bank" ? d.bankAccount : null],
    );
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'update','accounting.journal',$3,$4)", [
      ctx.tenantId, ctx.userId, id, JSON.stringify({ fields: Object.keys(input).filter((k) => input[k as keyof typeof input] !== undefined) }),
    ]);
    return r.rows[0] as Journal;
  });
}

export async function listDimensions(ctx: Ctx): Promise<Dimension[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    const dims = await listRows<{ id: string; key: string; name: string }>(tx, ctx, catalogue, "accounting.dimension", { orderBy: "name", limit: 100 });
    const vals = await listRows<{ id: string; dimension_id: string; code: string; name: string; is_active: boolean }>(tx, ctx, catalogue, "accounting.value", { orderBy: "name", limit: 500 });
    return dims.rows.map((d) => ({ ...d, values: vals.rows.filter((v) => v.dimension_id === d.id).map(({ id, code, name, is_active }) => ({ id, code, name, is_active })) }));
  });
}

export async function createDimension(ctx: Ctx, input: { key: string; name: string }): Promise<void> {
  const d = check(z.object({ key: z.string().trim().regex(/^[a-z][a-z0-9_]*$/, "Use lower-case letters, digits and underscores."), name: z.string().trim().min(1, "Enter a name.") }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ACCOUNT, "configure", null);
    await tx.query("INSERT INTO analytic_dimension (tenant_id, key, name) VALUES ($1,$2,$3)", [ctx.tenantId, d.key, d.name]);
  }).catch((e) => {
    if (uniqueViolation(e) !== null) throw new UserError("A tag category with this key already exists.");
    throw e;
  });
}

export async function addDimensionValue(ctx: Ctx, input: { dimensionKey: string; code: string; name: string }): Promise<{ id: string }> {
  const d = check(z.object({ dimensionKey: z.string(), code: z.string().trim().min(1, "Enter a code.").max(30), name: z.string().trim().min(1, "Enter a name.").max(100) }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ACCOUNT, "configure", null);
    const dim = await tx.query("SELECT id FROM analytic_dimension WHERE key = $1", [d.dimensionKey]);
    if (!dim.rowCount) throw new UserError("That tag category doesn't exist.");
    const r = await tx.query("INSERT INTO analytic_value (tenant_id, dimension_id, code, name) VALUES ($1,$2,$3,$4) RETURNING id", [ctx.tenantId, dim.rows[0].id, d.code, d.name]);
    return { id: r.rows[0].id as string };
  }).catch((e) => {
    if (uniqueViolation(e) !== null) throw new UserError("That code is already used in this category.");
    throw e;
  });
}

export async function setDimensionValueActive(ctx: Ctx, valueId: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ACCOUNT, "configure", null);
    await tx.query("UPDATE analytic_value SET is_active = $2 WHERE id = $1", [valueId, active]);
  });
}

export async function getSettings(ctx: Ctx): Promise<Record<string, string>> {
  return withTenant(ctx.tenantId, (tx) => getSettingsTx(tx, ctx));
}
export async function getSettingsTx(tx: Tx, ctx: Ctx): Promise<Record<string, string>> {
  await assertCan(tx, ctx, catalogue, ACCOUNT, "read");
  const r = await tx.query("SELECT key, account_id FROM account_setting");
  return Object.fromEntries(r.rows.map((x) => [x.key, x.account_id]));
}

export async function setSetting(ctx: Ctx, key: string, accountId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ACCOUNT, "configure", null);
    await tx.query("INSERT INTO account_setting (tenant_id, key, account_id) VALUES ($1,$2,$3) ON CONFLICT (tenant_id, key) DO UPDATE SET account_id = EXCLUDED.account_id", [ctx.tenantId, key, accountId]);
  }).catch(mapLedgerError);
}

export async function getLockDate(ctx: Ctx): Promise<string | null> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ACCOUNT, "read");
    return ((await tx.query("SELECT lock_date FROM accounting_lock")).rows[0]?.lock_date as string | undefined) ?? null;
  });
}

/** Close the books up to a date. It can only move forward, so a closed period never reopens by accident. */
export async function setLockDate(ctx: Ctx, date: string): Promise<void> {
  check(isoDate, date, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, MOVE, "lock", null);
    const cur = (await tx.query("SELECT lock_date::text AS d FROM accounting_lock")).rows[0]?.d as string | undefined;
    if (cur && date < cur) throw new UserError(`The books are already closed up to ${cur}. A closed period can't be reopened.`);
    await tx.query("INSERT INTO accounting_lock (tenant_id, lock_date) VALUES ($1,$2) ON CONFLICT (tenant_id) DO UPDATE SET lock_date = EXCLUDED.lock_date", [ctx.tenantId, date]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'accounting.lock','accounting',$3,$4)", [ctx.tenantId, ctx.userId, "lock", JSON.stringify({ lockDate: date })]);
  });
}

// ---------------------------------------------------------------- entries

const lineInput = z.object({
  accountId: uuid("Choose an account for every line."),
  partyId: z.string().uuid().nullable().optional().or(z.literal("").transform(() => null)),
  description: z.string().trim().max(300).optional(),
  debit: money.default("0"),
  credit: money.default("0"),
  dueDate: isoDate.optional().or(z.literal("").transform(() => undefined)),
  outletId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  /** dimension id -> value id */
  tags: z.record(z.string().uuid(), z.string().uuid()).optional(),
  /** dimension id -> the line split across several values, each with its share in percent (adding up to 100). Takes the place of tags[dimension]. */
  split: z.record(z.string().uuid(), z.array(z.object({ valueId: z.string().uuid(), share: z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter each share as a percentage like 60 or 33.33.") })).min(1).max(20)).optional(),
});
const moveInput = z.object({
  id: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  journalId: uuid("Choose a journal."),
  outletId: uuid("Choose the outlet."),
  date: isoDate,
  ref: z.string().trim().max(100).optional(),
  narration: z.string().trim().max(500).optional(),
  sourceType: z.string().max(40).optional(),
  sourceId: z.string().uuid().optional(),
  lines: z.array(lineInput).min(1, "Add the lines of the entry.").max(500),
});
export type MoveInput = z.input<typeof moveInput>;
/** Validate an entry the way saving does; for code that creates drafts inside its own transaction. */
export const parseMoveInput = (raw: MoveInput) => check(moveInput, raw, UserError);

/** A line shared across several tags of one category: dimension id -> values with their share in percent. */
export type TagSplit = Record<string, { valueId: string; share: string }[]>;

/**
 * Tag a ledger line: whole tags, splits (shares adding up to 100), then, on income and expense lines, any distribution
 * model for a category the line still has no tag in. The database checks the shares again when the transaction commits.
 */
/** Active distribution models, loaded once per entry; empty for entries that must not be tagged by them. */
type Models = { dimension_id: string; account_id: string | null; party_id: string | null; distribution: { valueId: string; share: string }[] }[];
async function loadModelsTx(tx: Tx): Promise<Models> {
  // Only tags still in use: a model never writes a tag that has been switched off.
  return (await tx.query(
    `SELECT m.dimension_id, m.account_id, m.party_id, m.distribution FROM analytic_model m
      WHERE m.is_active AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(m.distribution) x JOIN analytic_value v ON v.id = (x->>'valueId')::uuid WHERE NOT v.is_active)`,
  )).rows;
}

/** The one customer or supplier an entry is about, when all its lines that name one name the same; else none (models by partner don't apply). */
const soleParty = (lines: { partyId?: string | null }[]): string | null => {
  const ids = new Set(lines.map((l) => l.partyId).filter((x): x is string => !!x));
  return ids.size === 1 ? [...ids][0]! : null;
};

async function writeLineTags(
  tx: Tx, ctx: Ctx, lineId: string, accountId: string, partyId: string | null,
  tags: Record<string, string> | undefined, split: TagSplit | undefined, models: Models,
): Promise<void> {
  const insert = (dimension: string, value: string, share: string) =>
    tx.query("INSERT INTO move_line_tag (tenant_id, line_id, dimension_id, value_id, share) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, lineId, dimension, value, share]);
  const done = new Set<string>();
  for (const [dimension, parts] of Object.entries(split ?? {})) {
    if (!parts.length) continue;
    if (new Set(parts.map((x) => x.valueId)).size !== parts.length) throw new UserError("A tag can be named only once in a split.");
    const ok = (await tx.query("SELECT sum(x::numeric) = 100 AND bool_and(x::numeric > 0) AS ok FROM unnest($1::text[]) x", [parts.map((x) => x.share)])).rows[0].ok;
    if (!ok) throw new UserError("The shares of a split must add up to 100%.");
    for (const x of parts) await insert(dimension, x.valueId, x.share);
    done.add(dimension);
  }
  for (const [dimension, value] of Object.entries(tags ?? {})) {
    if (done.has(dimension) || !value) continue;
    await insert(dimension, value, "100");
    done.add(dimension);
  }
  const matching = models.filter((m) => !done.has(m.dimension_id) && (!m.account_id || m.account_id === accountId) && (!m.party_id || m.party_id === partyId));
  if (!matching.length) return;
  const type = (await tx.query("SELECT type FROM account WHERE id = $1", [accountId])).rows[0]?.type;
  if (type !== "income" && type !== "expense") return;
  // Most specific first: account and partner, then account, then partner.
  const rank = (m: Models[number]) => (m.account_id && m.party_id ? 0 : m.account_id ? 1 : 2);
  for (const m of matching.sort((x, y) => rank(x) - rank(y))) {
    if (done.has(m.dimension_id)) continue;
    for (const x of m.distribution) await insert(m.dimension_id, x.valueId, x.share);
    done.add(m.dimension_id);
  }
}

async function writeLines(tx: Tx, ctx: Ctx, moveId: string, defaultOutlet: string, lines: z.output<typeof lineInput>[]): Promise<void> {
  const docParty = soleParty(lines);
  const models = await loadModelsTx(tx);
  const outlets = new Set([defaultOutlet, ...lines.map((l) => l.outletId).filter((x): x is string => !!x)]);
  for (const o of outlets) await assertCanCreateAt(tx, ctx, catalogue, MOVE, o);
  let seq = 0;
  for (const l of lines) {
    if ((Number(l.debit) > 0) === (Number(l.credit) > 0)) throw new UserError("Each line needs either a debit or a credit amount, not both and not neither.");
    const r = await tx.query(
      `INSERT INTO move_line (tenant_id, move_id, seq, outlet_id, account_id, party_id, description, debit, credit, due_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [ctx.tenantId, moveId, ++seq, l.outletId ?? defaultOutlet, l.accountId, l.partyId ?? null, l.description || null, l.debit, l.credit, l.dueDate ?? null],
    );
    await writeLineTags(tx, ctx, r.rows[0].id as string, l.accountId, l.partyId ?? docParty, l.tags, l.split, models);
  }
}

/** Create a draft entry, or replace the contents of an existing draft. Nothing is booked until it is posted. */
export async function saveDraftMove(ctx: Ctx, raw: MoveInput): Promise<Move> {
  const d = check(moveInput, raw, UserError);
  return withTenant(ctx.tenantId, (tx) => saveDraftMoveTx(tx, ctx, d)).catch(mapLedgerError);
}

export async function saveDraftMoveTx(tx: Tx, ctx: Ctx, d: z.output<typeof moveInput>): Promise<Move> {
  let move: Move;
  if (d.id) {
    const cur = await getRow<Move>(tx, ctx, catalogue, MOVE, d.id);
    if (cur.status !== "draft") throw new UserError("Posted entries can't be changed. Reverse the entry instead.");
    move = await updateRow<Move>(tx, ctx, catalogue, MOVE, d.id, { journal_id: d.journalId, outlet_id: d.outletId, move_date: d.date, ref: d.ref || null, narration: d.narration || null });
    await tx.query("DELETE FROM move_line WHERE move_id = $1", [d.id]);
  } else {
    move = await insertRow<Move>(tx, ctx, catalogue, MOVE, {
      journal_id: d.journalId,
      outlet_id: d.outletId,
      move_date: d.date,
      ref: d.ref || null,
      narration: d.narration || null,
      source_type: d.sourceType ?? null,
      source_id: d.sourceId ?? null,
      created_by: ctx.userId,
    });
  }
  await writeLines(tx, ctx, move.id, d.outletId, d.lines);
  return getRow<Move>(tx, ctx, catalogue, MOVE, move.id);
}

/** Make a draft permanent: numbered, balanced, outside any locked period. */
export async function postMoveTx(tx: Tx, ctx: Ctx, id: string): Promise<Move> {
  const m = await getRow<Move>(tx, ctx, catalogue, MOVE, id);
  await assertCanActAt(tx, ctx, catalogue, MOVE, "post", m.outlet_id);
  if (m.status !== "draft") throw new UserError("This entry is already posted.");
  const j = await tx.query("SELECT code FROM journal WHERE id = $1", [m.journal_id]);
  const year = m.move_date.slice(0, 4);
  const number = await nextNumber(tx, ctx.tenantId, `accounting.move.${j.rows[0].code}.${year}`, `${j.rows[0].code}/${year}`);
  await tx.query("UPDATE move SET status = 'posted', number = $2, posted_by = $3, posted_at = now() WHERE id = $1", [id, number, ctx.userId]);
  await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'post','accounting.move',$3,$4)", [ctx.tenantId, ctx.userId, id, JSON.stringify({ number })]);
  return getRow<Move>(tx, ctx, catalogue, MOVE, id);
}

export const postMove = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => postMoveTx(tx, ctx, id)).catch(mapLedgerError);

/** For other modules: create and post an entry inside the caller's transaction (invoices, payments, stock...). */
export async function createPostedMoveTx(tx: Tx, ctx: Ctx, raw: MoveInput): Promise<Move> {
  const d = check(moveInput, raw, UserError);
  const draft = await saveDraftMoveTx(tx, ctx, d);
  return postMoveTx(tx, ctx, draft.id);
}

export async function deleteDraftMove(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const m = await getRow<Move>(tx, ctx, catalogue, MOVE, id);
    if (m.status !== "draft") throw new UserError("Posted entries can't be deleted. Reverse the entry instead.");
    await deleteRow(tx, ctx, catalogue, MOVE, id);
  }).catch(mapLedgerError);
}

/** Undo a posted entry with an equal and opposite one (same accounts, parties and tags). Each entry can be reversed once. */
export async function reverseMove(ctx: Ctx, id: string, opts: { date?: string; narration?: string } = {}): Promise<Move> {
  return withTenant(ctx.tenantId, async (tx) => {
    const m = await getRow<Move>(tx, ctx, catalogue, MOVE, id);
    await assertCanActAt(tx, ctx, catalogue, MOVE, "reverse", m.outlet_id);
    if (m.status !== "posted") throw new UserError("Only posted entries can be reversed. Delete the draft instead.");
    if (m.reverses_move_id) throw new UserError("A reversal can't be reversed. Enter a new entry instead.");
    const date = opts.date ? check(isoDate, opts.date, UserError) : new Date().toISOString().slice(0, 10);
    const lines = await tx.query(
      `SELECT l.id, l.outlet_id, l.account_id, l.party_id, l.description, l.debit::text AS debit, l.credit::text AS credit, l.due_date::text AS due_date
         FROM move_line l WHERE l.move_id = $1 ORDER BY l.seq`,
      [id],
    );
    const rev = await insertRow<Move>(tx, ctx, catalogue, MOVE, {
      journal_id: m.journal_id,
      outlet_id: m.outlet_id,
      move_date: date,
      ref: `Reversal of ${m.number}`,
      narration: opts.narration ?? m.narration,
      source_type: m.source_type,
      source_id: m.source_id,
      reverses_move_id: m.id,
      created_by: ctx.userId,
    });
    let seq = 0;
    for (const l of lines.rows) {
      const nl = await tx.query(
        "INSERT INTO move_line (tenant_id, move_id, seq, outlet_id, account_id, party_id, description, debit, credit, due_date) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id",
        [ctx.tenantId, rev.id, ++seq, l.outlet_id, l.account_id, l.party_id, l.description, l.credit, l.debit, l.due_date],
      );
      await tx.query("INSERT INTO move_line_tag (tenant_id, line_id, dimension_id, value_id, share) SELECT tenant_id, $2, dimension_id, value_id, share FROM move_line_tag WHERE line_id = $1", [l.id, nl.rows[0].id]);
    }
    return postMoveTx(tx, ctx, rev.id);
  }).catch(mapLedgerError);
}

export const getMove = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => getMoveTx(tx, ctx, id));

export async function getMoveTx(tx: Tx, ctx: Ctx, id: string): Promise<MoveView> {
  const m = await getRow<Move>(tx, ctx, catalogue, MOVE, id);
  const j = await tx.query("SELECT code FROM journal WHERE id = $1", [m.journal_id]);
  const lines = await tx.query(
    `SELECT l.id, l.seq, l.outlet_id, l.account_id, a.code AS account_code, a.name AS account_name, l.party_id, p.name AS party_name, l.description,
            l.debit::text AS debit, l.credit::text AS credit, l.due_date::text AS due_date,
            COALESCE((SELECT json_agg(json_build_object('dimension_id', d.id, 'dimension', d.name, 'value_id', v.id, 'value', v.name, 'share', t.share::text) ORDER BY d.name)
                        FROM move_line_tag t JOIN analytic_dimension d ON d.id = t.dimension_id JOIN analytic_value v ON v.id = t.value_id
                       WHERE t.line_id = l.id), '[]') AS tags
       FROM move_line l JOIN account a ON a.id = l.account_id LEFT JOIN party p ON p.id = l.party_id
      WHERE l.move_id = $1 ORDER BY l.seq`,
    [id],
  );
  const totals = await tx.query("SELECT COALESCE(sum(debit), 0)::text AS d, COALESCE(sum(credit), 0)::text AS c FROM move_line WHERE move_id = $1", [id]);
  return { ...m, journal_code: j.rows[0].code, lines: lines.rows, total_debit: totals.rows[0].d, total_credit: totals.rows[0].c };
}

export async function listMoves(
  ctx: Ctx,
  f: { status?: "draft" | "posted"; q?: string; from?: string; to?: string; journalId?: string; page?: number; pageSize?: number } = {},
): Promise<{ rows: (Move & { journal_code: string; total: string })[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MOVE, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, MOVE, "read");
    const params: unknown[] = [...scope.params];
    const extra: string[] = [];
    if (f.status) extra.push(`m.status = $${params.push(f.status)}`);
    if (f.from) extra.push(`m.move_date >= $${params.push(f.from)}`);
    if (f.to) extra.push(`m.move_date <= $${params.push(f.to)}`);
    if (f.journalId) extra.push(`m.journal_id = $${params.push(f.journalId)}`);
    if (f.q?.trim()) {
      const p = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      extra.push(`(m.number ILIKE ${p} OR m.ref ILIKE ${p} OR m.narration ILIKE ${p})`);
    }
    const size = Math.min(f.pageSize ?? 25, 200);
    const base = `FROM (SELECT * FROM move WHERE ${scope.sql}) m JOIN journal j ON j.id = m.journal_id ${extra.length ? "WHERE " + extra.join(" AND ") : ""}`;
    const rows = await tx.query(
      `SELECT m.id, m.outlet_id, m.journal_id, m.number, m.status, m.move_date::text AS move_date, m.ref, m.narration, m.source_type, m.source_id,
              m.reverses_move_id, m.created_by, m.posted_at, j.code AS journal_code,
              (SELECT COALESCE(sum(debit), 0)::text FROM move_line WHERE move_id = m.id) AS total
         ${base} ORDER BY m.move_date DESC, m.created_at DESC, m.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n ${base}`, params);
    return { rows: rows.rows, total: total.rows[0].n };
  });
}

// ---------------------------------------------------------------- reports (posted entries only, limited to outlets you may see)

export async function postedLines(tx: Tx, ctx: Ctx): Promise<{ cte: string; params: unknown[] }> {
  await assertCan(tx, ctx, catalogue, LINE, "read");
  const scope = await scopedWhere(tx, ctx, catalogue, LINE, "read");
  return {
    cte: `pl AS (SELECT l.id, l.account_id, l.party_id, l.outlet_id, l.debit, l.credit, l.due_date, l.description, m.move_date, m.number, m.id AS move_id, m.ref, m.source_type
                   FROM (SELECT * FROM move_line WHERE ${scope.sql}) l JOIN move m ON m.id = l.move_id WHERE m.status = 'posted')`,
    params: scope.params,
  };
}

export interface TrialRow {
  account_id: string;
  code: string;
  name: string;
  type: AccountType;
  debit: string;
  credit: string;
  balance: string; // debit minus credit
}

/** Every account's debits and credits up to a date (or within a range). Debits equal credits in total. */
export async function trialBalance(ctx: Ctx, f: { from?: string; to?: string; tagId?: string } = {}): Promise<{ rows: TrialRow[]; total_debit: string; total_credit: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    const { cte, params } = await postedLines(tx, ctx);
    const p = [...params];
    const cond: string[] = [];
    // Only the accounts that carry an account tag.
    if (f.tagId) cond.push(`EXISTS (SELECT 1 FROM account_tag_link k WHERE k.account_id = a.id AND k.tag_id = $${p.push(f.tagId)}::uuid)`);
    if (f.from) cond.push(`pl.move_date >= $${p.push(f.from)}`);
    if (f.to) cond.push(`pl.move_date <= $${p.push(f.to)}`);
    const r = await tx.query(
      `WITH ${cte}
       SELECT a.id AS account_id, a.code, a.name, a.type, COALESCE(sum(pl.debit), 0)::text AS debit, COALESCE(sum(pl.credit), 0)::text AS credit,
              (COALESCE(sum(pl.debit), 0) - COALESCE(sum(pl.credit), 0))::text AS balance
         FROM account a JOIN pl ON pl.account_id = a.id ${cond.length ? "AND " + cond.join(" AND ") : ""}
        GROUP BY a.id ORDER BY a.code`,
      p,
    );
    const t = await tx.query("SELECT COALESCE(sum(d), 0)::text AS d, COALESCE(sum(c), 0)::text AS c FROM unnest($1::numeric[], $2::numeric[]) AS x(d, c)", [r.rows.map((x) => x.debit), r.rows.map((x) => x.credit)]);
    return { rows: r.rows, total_debit: t.rows[0].d, total_credit: t.rows[0].c };
  });
}

export interface LedgerRow {
  move_id: string;
  number: string;
  move_date: string;
  ref: string | null;
  description: string | null;
  party_name: string | null;
  debit: string;
  credit: string;
  balance: string;
}

/** One account's history with a running balance. */
export async function generalLedger(ctx: Ctx, f: { accountId: string; from?: string; to?: string }): Promise<{ opening: string; rows: LedgerRow[] }> {
  return withTenant(ctx.tenantId, async (tx) => {
    const { cte, params } = await postedLines(tx, ctx);
    const p = [...params, f.accountId];
    const acct = `$${p.length}`;
    const from = f.from ? `$${p.push(f.from)}` : null;
    const to = f.to ? `$${p.push(f.to)}` : null;
    const opening = from
      ? (await tx.query(`WITH ${cte} SELECT (COALESCE(sum(debit), 0) - COALESCE(sum(credit), 0))::text AS o FROM pl WHERE account_id = ${acct} AND move_date < ${from}`, p)).rows[0].o
      : "0";
    const rows = await tx.query(
      `WITH ${cte}
       SELECT pl.move_id, pl.number, pl.move_date::text AS move_date, pl.ref, pl.description, party.name AS party_name, pl.debit::text AS debit, pl.credit::text AS credit,
              (${from ? `$${p.push(opening)}::numeric` : "0"} + sum(pl.debit - pl.credit) OVER (ORDER BY pl.move_date, pl.number, pl.id))::text AS balance
         FROM pl LEFT JOIN party ON party.id = pl.party_id
        WHERE pl.account_id = ${acct} ${from ? `AND pl.move_date >= ${from}` : ""} ${to ? `AND pl.move_date <= ${to}` : ""}
        ORDER BY pl.move_date, pl.number, pl.id`,
      p,
    );
    return { opening, rows: rows.rows };
  });
}

export interface PnlRow {
  account_id: string;
  code: string;
  name: string;
  type: "income" | "expense";
  amount: string; // income: credit minus debit; expense: debit minus credit
}

/** Profit and loss over a period, optionally for one tag (e.g. one vehicle or one business line). */
export async function profitAndLoss(
  ctx: Ctx,
  f: { from: string; to: string; tag?: { dimensionKey: string; valueId: string } },
): Promise<{ income: PnlRow[]; expense: PnlRow[]; total_income: string; total_expense: string; profit: string }> {
  check(z.object({ from: isoDate, to: isoDate }), { from: f.from, to: f.to }, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const { cte, params } = await postedLines(tx, ctx);
    const p = [...params, f.from, f.to];
    const range = `pl.move_date >= $${p.length - 1} AND pl.move_date <= $${p.length} AND pl.source_type IS DISTINCT FROM 'year_close'`;
    const tagJoin = f.tag
      ? `JOIN move_line_tag t ON t.line_id = pl.id JOIN analytic_dimension d ON d.id = t.dimension_id AND d.key = $${p.push(f.tag.dimensionKey)} AND t.value_id = $${p.push(f.tag.valueId)}`
      : "";
    const r = await tx.query(
      `WITH ${cte}
       SELECT a.id AS account_id, a.code, a.name, a.type,
              (CASE WHEN a.type = 'income' THEN sum(${f.tag ? "(pl.credit - pl.debit) * t.share / 100" : "pl.credit - pl.debit"}) ELSE sum(${f.tag ? "(pl.debit - pl.credit) * t.share / 100" : "pl.debit - pl.credit"}) END)::numeric(20, 2)::text AS amount
         FROM pl JOIN account a ON a.id = pl.account_id AND a.type IN ('income', 'expense') ${tagJoin}
        WHERE ${range} GROUP BY a.id ORDER BY a.code`,
      p,
    );
    const income = r.rows.filter((x) => x.type === "income") as PnlRow[];
    const expense = r.rows.filter((x) => x.type === "expense") as PnlRow[];
    const sums = await tx.query(
      `SELECT COALESCE(sum(i::numeric), 0)::text AS ti, COALESCE(sum(e::numeric), 0)::text AS te, (COALESCE(sum(i::numeric), 0) - COALESCE(sum(e::numeric), 0))::text AS p
         FROM (SELECT unnest($1::text[]) AS i, NULL::text AS e UNION ALL SELECT NULL, unnest($2::text[])) x`,
      [income.map((x) => x.amount), expense.map((x) => x.amount)],
    );
    return { income, expense, total_income: sums.rows[0].ti, total_expense: sums.rows[0].te, profit: sums.rows[0].p };
  });
}

export interface TagProfitRow {
  value_id: string | null;
  value: string;
  income: string;
  expense: string;
  profit: string;
}

/** Profit per tag value (per vehicle, per business line...). Lines without a tag in that category show as "Untagged". */
export async function profitByTag(ctx: Ctx, f: { dimensionKey: string; from: string; to: string }): Promise<TagProfitRow[]> {
  check(z.object({ from: isoDate, to: isoDate }), { from: f.from, to: f.to }, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const { cte, params } = await postedLines(tx, ctx);
    const p = [...params, f.dimensionKey, f.from, f.to];
    const k = `$${p.length - 2}`;
    const r = await tx.query(
      `WITH ${cte}, tagged AS (
         SELECT pl.id, pl.debit * COALESCE(t.share, 100) / 100 AS debit, pl.credit * COALESCE(t.share, 100) / 100 AS credit,
                pl.move_date, pl.source_type, a.type, v.id AS value_id, COALESCE(v.name, 'Untagged') AS value_name
           FROM pl JOIN account a ON a.id = pl.account_id AND a.type IN ('income', 'expense')
           LEFT JOIN (move_line_tag t JOIN analytic_dimension d ON d.id = t.dimension_id AND d.key = ${k} JOIN analytic_value v ON v.id = t.value_id) ON t.line_id = pl.id
          WHERE pl.move_date >= $${p.length - 1} AND pl.move_date <= $${p.length} AND pl.source_type IS DISTINCT FROM 'year_close')
       SELECT value_id, value_name AS value,
              COALESCE(sum(credit - debit) FILTER (WHERE type = 'income'), 0)::numeric(20, 2)::text AS income,
              COALESCE(sum(debit - credit) FILTER (WHERE type = 'expense'), 0)::numeric(20, 2)::text AS expense,
              (COALESCE(sum(credit - debit) FILTER (WHERE type = 'income'), 0) - COALESCE(sum(debit - credit) FILTER (WHERE type = 'expense'), 0))::numeric(20, 2)::text AS profit
         FROM tagged GROUP BY value_id, value_name ORDER BY value_name`,
      p,
    );
    return r.rows;
  });
}

export type AnalyticDim = "value" | "account" | "month" | "partner" | "journal";

/**
 * The analytic report: posted lines tagged in one category (business line, vehicle, project...), crossed by two of tag,
 * account, month, partner and journal. Amounts are credit less debit, so income is positive and costs negative, and a
 * tag's total is what it earned. Only tagged lines count; untagged lines are not analytic.
 */
export async function analyticReport(
  ctx: Ctx,
  f: { dimensionKey: string; rows: AnalyticDim; cols: AnalyticDim; from?: string; to?: string; accountTypes?: AccountType[] },
): Promise<{ row: string | null; col: string | null; count: number; total: string }[]> {
  check(z.object({ from: isoDate.optional(), to: isoDate.optional() }), { from: f.from || undefined, to: f.to || undefined }, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const { cte, params } = await postedLines(tx, ctx);
    const p = [...params];
    const dim = (d: AnalyticDim) =>
      d === "value" ? "v.name" : d === "account" ? "(a.code || ' ' || a.name)" : d === "month" ? "to_char(pl.move_date, 'YYYY-MM')" : d === "partner" ? "COALESCE(pa.name, '—')" : "j.code";
    const where = [`d.key = $${p.push(f.dimensionKey)}`];
    if (f.from) where.push(`pl.move_date >= $${p.push(f.from)}::date`);
    if (f.to) where.push(`pl.move_date <= $${p.push(f.to)}::date`);
    if (f.accountTypes?.length) where.push(`a.type = ANY($${p.push(f.accountTypes)}::text[])`);
    const r = await tx.query(
      `WITH ${cte}
       SELECT ${dim(f.rows)} AS r, ${dim(f.cols)} AS c, count(*)::int AS count, COALESCE(sum((pl.credit - pl.debit) * t.share / 100), 0)::numeric(20, 2)::text AS total
         FROM pl JOIN move_line_tag t ON t.line_id = pl.id JOIN analytic_dimension d ON d.id = t.dimension_id JOIN analytic_value v ON v.id = t.value_id
         JOIN account a ON a.id = pl.account_id JOIN move m ON m.id = pl.move_id JOIN journal j ON j.id = m.journal_id
         LEFT JOIN party pa ON pa.id = pl.party_id
        WHERE ${where.join(" AND ")} AND pl.source_type IS DISTINCT FROM 'year_close'
        GROUP BY GROUPING SETS ((${dim(f.rows)}, ${dim(f.cols)}), (${dim(f.rows)}), (${dim(f.cols)}), ())`,
      p,
    );
    return r.rows.map((x) => ({ row: x.r, col: x.c, count: x.count, total: x.total }));
  });
}

export interface BalanceSheet {
  assets: { code: string; name: string; amount: string }[];
  liabilities: { code: string; name: string; amount: string }[];
  equity: { code: string; name: string; amount: string }[];
  current_earnings: string;
  total_assets: string;
  total_liabilities_and_equity: string;
}

/** What the company owns and owes at a date. Profit not yet moved to equity is shown as "current earnings", so it always balances. */
export async function balanceSheet(ctx: Ctx, asOf: string): Promise<BalanceSheet> {
  check(isoDate, asOf, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const { cte, params } = await postedLines(tx, ctx);
    const p = [...params, asOf];
    const rows = await tx.query(
      `WITH ${cte}
       SELECT a.code, a.name, a.type,
              (CASE WHEN a.type = 'asset' THEN sum(pl.debit - pl.credit) ELSE sum(pl.credit - pl.debit) END)::text AS amount
         FROM pl JOIN account a ON a.id = pl.account_id AND a.type IN ('asset', 'liability', 'equity')
        WHERE pl.move_date <= $${p.length} GROUP BY a.id HAVING sum(pl.debit - pl.credit) <> 0 ORDER BY a.code`,
      p,
    );
    const totals = await tx.query(
      `WITH ${cte}, t AS (SELECT a.type, sum(pl.debit - pl.credit) AS net FROM pl JOIN account a ON a.id = pl.account_id WHERE pl.move_date <= $${p.length} GROUP BY a.type)
       SELECT COALESCE(sum(net) FILTER (WHERE type = 'asset'), 0)::text AS assets,
              COALESCE(-sum(net) FILTER (WHERE type IN ('income', 'expense')), 0)::text AS earnings,
              COALESCE(-sum(net) FILTER (WHERE type IN ('liability', 'equity', 'income', 'expense')), 0)::text AS liabilities_and_equity
         FROM t`,
      p,
    );
    const by = (type: string) => rows.rows.filter((x) => x.type === type).map((x) => ({ code: x.code, name: x.name, amount: x.amount }));
    return {
      assets: by("asset"),
      liabilities: by("liability"),
      equity: by("equity"),
      current_earnings: totals.rows[0].earnings,
      total_assets: totals.rows[0].assets,
      total_liabilities_and_equity: totals.rows[0].liabilities_and_equity,
    };
  });
}

/** Balance per customer or supplier (receivable or payable accounts), as of a date. */
export async function partyBalances(ctx: Ctx, kind: "receivable" | "payable", asOf: string): Promise<{ party_id: string; party_name: string; balance: string }[]> {
  check(isoDate, asOf, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const { cte, params } = await postedLines(tx, ctx);
    const p = [...params, asOf, kind];
    const r = await tx.query(
      `WITH ${cte}
       SELECT pl.party_id, party.name AS party_name,
              (CASE WHEN $${p.length} = 'receivable' THEN sum(pl.debit - pl.credit) ELSE sum(pl.credit - pl.debit) END)::text AS balance
         FROM pl JOIN account a ON a.id = pl.account_id AND a.subtype = $${p.length} JOIN party ON party.id = pl.party_id
        WHERE pl.move_date <= $${p.length - 1} GROUP BY pl.party_id, party.name HAVING sum(pl.debit - pl.credit) <> 0 ORDER BY party.name`,
      p,
    );
    return r.rows;
  });
}

// ---------------------------------------------------------------- trusted posting for other modules

export interface SystemEntry {
  journalCode: string;
  outletId: string;
  date: string;
  ref?: string;
  narration?: string;
  sourceType?: string;
  sourceId?: string;
  lines: { accountId: string; partyId?: string | null; debit?: string; credit?: string; description?: string; dueDate?: string | null; tags?: Record<string, string>; split?: TagSplit }[];
}

/**
 * Book an entry on behalf of another module (an invoice, a payment, a stock movement), as that module's own
 * trusted code: the person who clicked "post invoice" need not hold accounting permissions. The database still
 * enforces balance, numbering, the period lock and immutability. Never expose this to request input directly.
 */
export async function postSystemEntryTx(tx: Tx, ctx: Ctx, e: SystemEntry): Promise<{ id: string; number: string }> {
  const j = await tx.query("SELECT id FROM journal WHERE code = $1", [e.journalCode]);
  if (!j.rowCount) throw new UserError(`The ${e.journalCode} journal is missing. Ask an accounting manager to set it up.`);
  const m = await tx.query(
    `INSERT INTO move (tenant_id, outlet_id, journal_id, move_date, ref, narration, source_type, source_id, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [ctx.tenantId, e.outletId, j.rows[0].id, e.date, e.ref ?? null, e.narration ?? null, e.sourceType ?? null, e.sourceId ?? null, ctx.userId],
  );
  const id = m.rows[0].id as string;
  // Distribution models match on the document's customer or supplier, which only its receivable or payable line names.
  const docParty = soleParty(e.lines);
  // The year-end close empties income and expense into retained earnings; tagging it would cancel each tag's year.
  const models = e.sourceType === "year_close" ? [] : await loadModelsTx(tx);
  let seq = 0;
  for (const l of e.lines) {
    const debit = l.debit ?? "0";
    const credit = l.credit ?? "0";
    if (Number(debit) === 0 && Number(credit) === 0) continue; // zero lines carry no information
    const r = await tx.query(
      `INSERT INTO move_line (tenant_id, move_id, seq, outlet_id, account_id, party_id, description, debit, credit, due_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [ctx.tenantId, id, ++seq, e.outletId, l.accountId, l.partyId ?? null, l.description ?? null, debit, credit, l.dueDate ?? null],
    );
    await writeLineTags(tx, ctx, r.rows[0].id as string, l.accountId, l.partyId ?? docParty, l.tags, l.split, models);
  }
  const year = e.date.slice(0, 4);
  const number = await nextNumber(tx, ctx.tenantId, `accounting.move.${e.journalCode}.${year}`, `${e.journalCode}/${year}`);
  await tx.query("UPDATE move SET status = 'posted', number = $2, posted_by = $3, posted_at = now() WHERE id = $1", [id, number, ctx.userId]);
  return { id, number };
}

/** Reverse a posted entry as trusted code (cancelling an invoice or payment). */
export async function reverseSystemEntryTx(tx: Tx, ctx: Ctx, moveId: string, date: string): Promise<{ id: string; number: string }> {
  const m = (await tx.query("SELECT outlet_id, journal_id, number, narration, source_type, source_id, status, reverses_move_id FROM move WHERE id = $1", [moveId])).rows[0];
  if (!m || m.status !== "posted") throw new UserError("Only posted entries can be reversed.");
  if (m.reverses_move_id) throw new UserError("A reversal can't be reversed.");
  const lines = await tx.query("SELECT id, outlet_id, account_id, party_id, description, debit::text AS debit, credit::text AS credit, due_date::text AS due_date FROM move_line WHERE move_id = $1 ORDER BY seq", [moveId]);
  const rev = await tx.query(
    `INSERT INTO move (tenant_id, outlet_id, journal_id, move_date, ref, narration, source_type, source_id, reverses_move_id, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [ctx.tenantId, m.outlet_id, m.journal_id, date, `Reversal of ${m.number}`, m.narration, m.source_type, m.source_id, moveId, ctx.userId],
  );
  let seq = 0;
  for (const l of lines.rows) {
    const nl = await tx.query(
      "INSERT INTO move_line (tenant_id, move_id, seq, outlet_id, account_id, party_id, description, debit, credit, due_date) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id",
      [ctx.tenantId, rev.rows[0].id, ++seq, l.outlet_id, l.account_id, l.party_id, l.description, l.credit, l.debit, l.due_date],
    );
    await tx.query("INSERT INTO move_line_tag (tenant_id, line_id, dimension_id, value_id, share) SELECT tenant_id, $2, dimension_id, value_id, share FROM move_line_tag WHERE line_id = $1", [l.id, nl.rows[0].id]);
  }
  const code = (await tx.query("SELECT code FROM journal WHERE id = $1", [m.journal_id])).rows[0].code as string;
  const number = await nextNumber(tx, ctx.tenantId, `accounting.move.${code}.${date.slice(0, 4)}`, `${code}/${date.slice(0, 4)}`);
  await tx.query("UPDATE move SET status = 'posted', number = $2, posted_by = $3, posted_at = now() WHERE id = $1", [rev.rows[0].id, number, ctx.userId]);
  return { id: rev.rows[0].id as string, number };
}

/** Account ids for the system purposes (receivable, vat_output...). Trusted-code read, no permission check. */
export async function settingsTx(tx: Tx): Promise<Record<string, string>> {
  const r = await tx.query("SELECT key, account_id FROM account_setting");
  return Object.fromEntries(r.rows.map((x) => [x.key, x.account_id as string]));
}

export interface JournalCard {
  id: string;
  code: string;
  name: string;
  kind: Journal["kind"];
  drafts: number;
  /** Posted entries this month and what they moved (sum of debits). */
  thisMonth: { count: number; amount: string };
  /** Bank and cash journals: the balance of their own account, or of the company's bank or cash account. Other journals: null. */
  balance: string | null;
  /** Posted amount per month for the last twelve months (for the small chart only). */
  months: { month: string; label: string; value: number }[];
}

/** One card per active journal for the accounting dashboard. Every sum is done in the database. */
export async function journalCards(ctx: Ctx): Promise<JournalCard[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MOVE, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, MOVE, "read");
    const src = `(SELECT * FROM move WHERE ${scope.sql}) m`;
    // A bank or cash journal shows the balance of its own account, or of the company's bank or cash account when it has none.
    const settings = await settingsTx(tx);
    const bankP = scope.params.length + 1;
    const cashP = scope.params.length + 2;
    const head = await tx.query(
      `SELECT j.id, j.code, j.name, j.kind,
              (SELECT count(*)::int FROM ${src} WHERE m.journal_id = j.id AND m.status = 'draft') AS drafts,
              (SELECT count(*)::int FROM ${src} WHERE m.journal_id = j.id AND m.status = 'posted' AND date_trunc('month', m.move_date) = date_trunc('month', current_date)) AS month_n,
              (SELECT COALESCE(sum(l.debit), 0)::numeric(20,2)::text FROM ${src} JOIN move_line l ON l.move_id = m.id
                WHERE m.journal_id = j.id AND m.status = 'posted' AND date_trunc('month', m.move_date) = date_trunc('month', current_date)) AS month_amount,
              CASE WHEN j.kind IN ('bank', 'cash') THEN
                (SELECT COALESCE(sum(l.debit - l.credit), 0)::numeric(20,2)::text FROM ${src} JOIN move_line l ON l.move_id = m.id
                  WHERE m.status = 'posted' AND l.account_id = COALESCE(j.default_account_id, CASE j.kind WHEN 'bank' THEN $${bankP}::uuid ELSE $${cashP}::uuid END)) END AS balance
         FROM journal j WHERE j.is_active
        ORDER BY array_position(ARRAY['sales', 'purchase', 'bank', 'cash', 'general'], j.kind), j.code NOT IN ('SAL', 'PUR', 'BNK', 'CSH', 'GEN'), j.code`,
      [...scope.params, settings.bank, settings.cash],
    );
    const months = await tx.query(
      `WITH g AS (SELECT to_char(x, 'YYYY-MM') AS month, to_char(x, 'Mon') AS label FROM generate_series(date_trunc('month', current_date) - interval '11 months', date_trunc('month', current_date), interval '1 month') x)
       SELECT j.id AS journal_id, g.month, g.label,
              COALESCE((SELECT sum(l.debit) FROM ${src} JOIN move_line l ON l.move_id = m.id
                         WHERE m.journal_id = j.id AND m.status = 'posted' AND to_char(m.move_date, 'YYYY-MM') = g.month), 0)::float8 AS value
         FROM journal j CROSS JOIN g WHERE j.is_active ORDER BY g.month`,
      scope.params,
    );
    return head.rows.map((r) => ({
      id: r.id, code: r.code, name: r.name, kind: r.kind, drafts: r.drafts,
      thisMonth: { count: r.month_n, amount: r.month_amount }, balance: r.balance ?? null,
      months: months.rows.filter((x) => x.journal_id === r.id).map((x) => ({ month: x.month, label: x.label, value: x.value })),
    }));
  });
}
