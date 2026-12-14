import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, isoDate, uuid } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, assertRowAccess, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const EXP = "expenses.expense";
const CAT = "expenses.category";

export interface Category {
  id: string; name: string; is_active: boolean; max_per_claim: string | null; max_per_month: string | null; receipt_over: string | null;
  /** A fixed price per unit (mileage): the claim gives a quantity and the amount follows. */
  unit_cost: string | null; unit_label: string | null; code: string | null; guideline: string | null;
}
export interface Expense {
  id: string; number: string; employee_id: string; user_id: string; approver_id: string | null; category_id: string; description: string; expense_date: string; amount: string;
  state: "draft" | "submitted" | "approved" | "refused" | "paid"; submitted_at: string | null; decided_by: string | null; decided_at: string | null; decision_note: string | null;
  paid_on: string | null; paid_by: string | null; move_id: string | null; payment_move_id: string | null; created_by: string; created_at: string; updated_at: string;
  /** Who paid: the employee (to be paid back) or the company (card or bank, nothing to pay back). */
  payer: "employee" | "company"; quantity: string; unit_price: string | null; notes: string | null; split_from_id: string | null;
}
export interface ExpenseRow extends Expense {
  employee_name: string; category_name: string; approver_name: string | null; department_name: string | null; unit_label: string | null; split_count: number; has_receipt: boolean;
}

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("That name is already used.");
  if (pgCode(err) === "23503") throw new UserError("That is still used by claims. Switch it off instead.");
  throw err;
};

// ---------------------------------------------------------------- categories

export const listCategories = (ctx: Ctx, includeInactive = false) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CAT, "read");
    return (await tx.query("SELECT id, name, is_active, max_per_claim::text, max_per_month::text, receipt_over::text, unit_cost::text, unit_label, code, guideline FROM expense_category WHERE ($1::boolean OR is_active) ORDER BY name", [includeInactive])).rows as Category[];
  });

const limit = z.union([z.literal(""), z.null(), z.string().trim().regex(/^\d{1,16}(\.\d{1,2})?$/, "Enter an amount like 5000 or 5000.50.")]).transform((v) => (v === "" || v === null ? null : v)).optional();

const optText = (max: number) => z.union([z.string().trim().max(max), z.null()]).optional().transform((v) => (v === undefined ? undefined : v || null));

export async function saveCategory(ctx: Ctx, input: {
  id?: string; name: string; isActive?: boolean; maxPerClaim?: string | null; maxPerMonth?: string | null; receiptOver?: string | null;
  unitCost?: string | null; unitLabel?: string | null; code?: string | null; guideline?: string | null;
}): Promise<Category> {
  const d = check(z.object({
    id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a name.").max(60), isActive: z.boolean().optional(), maxPerClaim: limit, maxPerMonth: limit, receiptOver: limit,
    unitCost: limit, unitLabel: optText(20), code: optText(20), guideline: optText(300),
  }), input, UserError);
  if (d.unitCost !== undefined && d.unitCost !== null && Number(d.unitCost) <= 0) throw new UserError("The price per unit must be more than zero, or empty when people type the amount.");
  for (const [v, what] of [[d.maxPerClaim, "The limit per claim"], [d.maxPerMonth, "The limit per month"]] as const) if (v !== undefined && v !== null && Number(v) <= 0) throw new UserError(`${what} must be more than zero, or empty for no limit.`);
  if (d.maxPerClaim && d.maxPerMonth && Number(d.maxPerMonth) < Number(d.maxPerClaim)) throw new UserError("The limit per month can't be lower than the limit per claim.");
  return withTenant(ctx.tenantId, (tx) => {
    const vals: Record<string, unknown> = { name: d.name };
    if (d.isActive !== undefined) vals.is_active = d.isActive;
    if (d.maxPerClaim !== undefined) vals.max_per_claim = d.maxPerClaim;
    if (d.maxPerMonth !== undefined) vals.max_per_month = d.maxPerMonth;
    if (d.receiptOver !== undefined) vals.receipt_over = d.receiptOver;
    if (d.unitCost !== undefined) vals.unit_cost = d.unitCost;
    if (d.unitLabel !== undefined) vals.unit_label = d.unitLabel;
    if (d.code !== undefined) vals.code = d.code;
    if (d.guideline !== undefined) vals.guideline = d.guideline;
    return d.id ? updateRow<Category>(tx, ctx, catalogue, CAT, d.id, vals) : insertRow<Category>(tx, ctx, catalogue, CAT, vals);
  }).catch(friendly);
}

// ---------------------------------------------------------------- claims

const claimInput = z.object({
  categoryId: uuid("Choose what the money was spent on."),
  description: z.string().trim().min(1, "Say what it was for.").max(300),
  expenseDate: isoDate,
  // Required unless the kind has a fixed price per unit; then the quantity is asked for and the amount follows.
  amount: z.union([z.literal(""), decimal({ int: 14, frac: 2, min: "positive", message: "Enter the amount spent (more than zero, up to 2 decimals)." })]).optional(),
  quantity: z.union([z.literal(""), decimal({ int: 10, frac: 3, min: "positive", message: "Enter a quantity more than zero (up to 3 decimals)." })]).optional(),
  payer: z.enum(["employee", "company"]).optional(),
  notes: optText(2000),
  employeeId: z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional(),
});

/** The amount and unit price for a claim of this kind: quantity times the fixed price (in SQL), or the amount typed. */
async function priceClaim(tx: Tx, categoryId: string, amount: string | undefined, quantity: string | undefined): Promise<{ amount: string; quantity: string; unit_price: string | null }> {
  const cat = (await tx.query("SELECT unit_cost::text AS unit_cost FROM expense_category WHERE id = $1", [categoryId])).rows[0];
  if (cat?.unit_cost) {
    if (!quantity) throw new UserError("Enter the quantity. This kind of expense has a fixed price per unit.");
    const r = (await tx.query("SELECT round($1::numeric * $2::numeric, 2)::text AS amount", [quantity, cat.unit_cost])).rows[0];
    if (r.amount === "0.00") throw new UserError("That quantity comes to nothing. Enter a larger one.");
    return { amount: r.amount, quantity, unit_price: cat.unit_cost };
  }
  if (!amount) throw new UserError("Enter the amount spent (more than zero, up to 2 decimals).");
  return { amount, quantity: "1", unit_price: null };
}
export type ExpenseInput = z.input<typeof claimInput>;

/** Write a claim as a draft, for yourself (or, for officers, for someone else). Attach the receipt on the claim's page. */
export async function createExpense(ctx: Ctx, raw: ExpenseInput): Promise<Expense> {
  const d = check(claimInput, raw, UserError);
  if (d.expenseDate > new Date(Date.now() + 86400_000).toISOString().slice(0, 10)) throw new UserError("The date can't be in the future.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, EXP, "create");
    const mine = (await tx.query("SELECT id FROM hr_employee WHERE user_id = $1 AND state = 'active'", [ctx.userId])).rows[0]?.id as string | undefined;
    const employeeId = d.employeeId ?? mine;
    if (!employeeId) throw new UserError("You are not on the people list yet. Ask HR to add you.");
    const emp = (await tx.query("SELECT id, name, user_id, manager_id, expense_approver_id, state FROM hr_employee WHERE id = $1", [employeeId])).rows[0];
    if (!emp) throw new UserError("That person doesn't exist.");
    if (emp.state !== "active") throw new UserError("This person has left.");
    if (!emp.user_id) throw new UserError("This person has no sign-in account, so their claim can't be followed up. Link an account first.");
    if (employeeId !== mine) await assertCanActAt(tx, ctx, catalogue, EXP, "pay", null); // writing for someone else is for officers
    const cat = (await tx.query("SELECT is_active FROM expense_category WHERE id = $1", [d.categoryId])).rows[0];
    if (!cat?.is_active) throw new UserError("That kind of expense isn't available.");
    // The person HR named as expense approver decides, else the manager.
    const decider = emp.expense_approver_id ?? emp.manager_id;
    const manager = decider ? ((await tx.query("SELECT user_id FROM hr_employee WHERE id = $1", [decider])).rows[0]?.user_id as string | null) : null;
    const price = await priceClaim(tx, d.categoryId, d.amount || undefined, d.quantity || undefined);
    return insertRow<Expense>(tx, ctx, catalogue, EXP, {
      number: await nextNumber(tx, ctx.tenantId, "expenses.expense", "EXP"), employee_id: employeeId, user_id: emp.user_id, approver_id: manager, category_id: d.categoryId,
      description: d.description, expense_date: d.expenseDate, ...price, payer: d.payer ?? "employee", notes: d.notes ?? null, created_by: ctx.userId,
    });
  }).catch(friendly);
}

export async function updateExpense(ctx: Ctx, id: string, raw: Partial<Omit<ExpenseInput, "employeeId">>): Promise<Expense> {
  const d = check(claimInput.omit({ employeeId: true }).partial(), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Expense>(tx, ctx, catalogue, EXP, id);
    if (cur.state !== "draft" && cur.state !== "refused") throw new UserError("Only a draft or a refused claim can be changed.");
    const vals: Record<string, unknown> = {};
    if (d.categoryId) vals.category_id = d.categoryId;
    if (d.description !== undefined) vals.description = d.description;
    if (d.expenseDate) vals.expense_date = d.expenseDate;
    if (d.payer) vals.payer = d.payer;
    if (d.notes !== undefined) vals.notes = d.notes;
    if (d.amount || d.quantity || d.categoryId) {
      const fixed = (await tx.query("SELECT unit_cost IS NOT NULL AS fixed FROM expense_category WHERE id = $1", [d.categoryId ?? cur.category_id])).rows[0]?.fixed;
      // Keep what the claim already says when the form only sends the other field.
      Object.assign(vals, await priceClaim(tx, d.categoryId ?? cur.category_id, d.amount || (fixed ? undefined : cur.amount), d.quantity || (fixed && cur.unit_price ? cur.quantity : undefined)));
    }
    if (cur.state === "refused") { vals.state = "draft"; vals.decided_by = null; vals.decided_at = null; vals.decision_note = null; }
    return Object.keys(vals).length ? updateRow<Expense>(tx, ctx, catalogue, EXP, id, vals) : cur;
  }).catch(friendly);
}

export async function deleteExpense(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Expense>(tx, ctx, catalogue, EXP, id);
    if (cur.state !== "draft") throw new UserError("Only a draft claim can be deleted.");
    await deleteRow(tx, ctx, catalogue, EXP, id);
  });
}

/**
 * Send the claim to the person who decides. A receipt is expected (unless the kind of expense only asks for one above some amount), and the claim must be within
 * the kind's limits: so much per claim, and so much per person per month counting what they already sent that month.
 */
export async function submitExpense(ctx: Ctx, id: string, opts: { requireReceipt?: boolean } = {}): Promise<Expense> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Expense>(tx, ctx, catalogue, EXP, id);
    if (cur.state !== "draft") throw new UserError("This claim has already been sent.");
    const cat = (await tx.query("SELECT name, max_per_claim::text AS per_claim, max_per_month::text AS per_month, receipt_over::text AS receipt_over FROM expense_category WHERE id = $1", [cur.category_id])).rows[0];
    if (cat.per_claim && Number(cur.amount) > Number(cat.per_claim)) throw new UserError(`${cat.name} claims are limited to ${cat.per_claim} each. This one is ${cur.amount}. Split it, or ask your manager for an exception.`);
    if (cat.per_month) {
      const used = (await tx.query(
        "SELECT COALESCE(sum(amount), 0)::numeric(20,2)::text AS s FROM expense WHERE user_id = $1 AND category_id = $2 AND id <> $3 AND state IN ('submitted', 'approved', 'paid') AND date_trunc('month', expense_date) = date_trunc('month', $4::date)",
        [cur.user_id, cur.category_id, id, cur.expense_date],
      )).rows[0].s as string;
      const left = (await tx.query("SELECT GREATEST($1::numeric - $2::numeric, 0)::text AS v, ($2::numeric + $3::numeric > $1::numeric) AS over", [cat.per_month, used, cur.amount])).rows[0];
      if (left.over) throw new UserError(`${cat.name} claims are limited to ${cat.per_month} a month. ${used} is already claimed for that month, so ${left.v} is left.`);
    }
    const needReceipt = opts.requireReceipt !== false && (cat.receipt_over === null || Number(cur.amount) > Number(cat.receipt_over));
    if (needReceipt) {
      const files = await tx.query("SELECT 1 FROM file WHERE entity = $1 AND record_id = $2 AND deleted_at IS NULL LIMIT 1", [EXP, id]);
      if (!files.rowCount) throw new UserError("Attach the receipt before sending the claim.");
    }
    return updateRow<Expense>(tx, ctx, catalogue, EXP, id, { state: "submitted", submitted_at: new Date().toISOString() });
  });
}

/**
 * Back to draft: the person withdraws a claim still waiting for a decision (to change it), or one that was refused. An approved claim already has its
 * accounting entry, so it can't go back.
 */
export async function resetExpense(ctx: Ctx, id: string): Promise<Expense> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Expense>(tx, ctx, catalogue, EXP, id);
    if (cur.state !== "submitted" && cur.state !== "refused") throw new UserError(cur.state === "draft" ? "This claim is already a draft." : "An approved claim is booked and can't go back to draft.");
    if (cur.user_id !== ctx.userId) await assertCanActAt(tx, ctx, catalogue, EXP, "approve", null);
    return updateRow<Expense>(tx, ctx, catalogue, EXP, id, { state: "draft", submitted_at: null, decided_by: null, decided_at: null, decision_note: null });
  });
}

/**
 * Split a draft claim into parts, for example a hotel bill with meals on it. The parts must add up to the claim exactly (checked in SQL). The first
 * part stays on this claim; each other part becomes a new draft that remembers where it came from and carries the same receipts.
 */
export async function splitExpense(ctx: Ctx, id: string, parts: { amount: string; categoryId?: string; description?: string }[]): Promise<Expense[]> {
  if (parts.length < 2) throw new UserError("Split into at least two parts.");
  if (parts.length > 10) throw new UserError("Split into at most ten parts.");
  const amount = decimal({ int: 14, frac: 2, min: "positive", message: "Each part needs an amount more than zero (up to 2 decimals)." });
  const clean = parts.map((p) => ({ amount: check(amount, p.amount, UserError), categoryId: p.categoryId || undefined, description: p.description?.trim() || undefined }));
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Expense>(tx, ctx, catalogue, EXP, id);
    if (cur.state !== "draft") throw new UserError("Only a draft claim can be split. Take it back to draft first.");
    if (cur.unit_price) throw new UserError("This claim is priced per unit. Change the quantity instead of splitting it.");
    const sum = (await tx.query("SELECT sum(a)::numeric(20,2)::text AS s, sum(a) = $2::numeric AS ok FROM unnest($1::numeric[]) a", [clean.map((p) => p.amount), cur.amount])).rows[0];
    if (!sum.ok) throw new UserError(`The parts add up to ${sum.s}, but the claim is ${cur.amount}. Make them match.`);
    for (const p of clean) if (p.categoryId) {
      const c = (await tx.query("SELECT is_active, unit_cost IS NOT NULL AS fixed FROM expense_category WHERE id = $1", [p.categoryId])).rows[0];
      if (!c?.is_active) throw new UserError("That kind of expense isn't available.");
      if (c.fixed) throw new UserError("A part can't use a kind priced per unit. Make a separate claim for it.");
    }
    const [first, ...rest] = clean;
    const out = [await updateRow<Expense>(tx, ctx, catalogue, EXP, id, { amount: first!.amount, ...(first!.categoryId ? { category_id: first!.categoryId } : {}), ...(first!.description ? { description: first!.description } : {}) })];
    for (const p of rest) {
      const part = await insertRow<Expense>(tx, ctx, catalogue, EXP, {
        number: await nextNumber(tx, ctx.tenantId, "expenses.expense", "EXP"), employee_id: cur.employee_id, user_id: cur.user_id, approver_id: cur.approver_id,
        category_id: p.categoryId ?? cur.category_id, description: p.description ?? cur.description, expense_date: cur.expense_date, amount: p.amount,
        payer: cur.payer, notes: cur.notes, split_from_id: id, created_by: ctx.userId,
      });
      // The same receipt backs every part. The bytes are shared, so the clean-up keeps them while any part still uses them.
      await tx.query(
        `INSERT INTO file (tenant_id, entity, record_id, name, mime, size_bytes, sha256, storage_key, uploaded_by)
         SELECT tenant_id, entity, $2, name, mime, size_bytes, sha256, storage_key, uploaded_by FROM file WHERE entity = $3 AND record_id = $1 AND deleted_at IS NULL`,
        [id, part.id, EXP],
      );
      out.push(part);
    }
    return out;
  }).catch(friendly);
}

/** The team lead or an officer decides. Nobody decides their own claim. A refusal needs a reason, and sends the claim back for correction. */
export async function decideExpense(ctx: Ctx, id: string, decision: "approve" | "refuse", note?: string): Promise<Expense> {
  const reason = (note ?? "").trim();
  if (decision === "refuse" && !reason) throw new UserError("Say why the claim is refused.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, EXP, "approve", null);
    await assertRowAccess(tx, ctx, catalogue, EXP, "write", id);
    const e = await getRow<Expense>(tx, ctx, catalogue, EXP, id);
    if (e.state !== "submitted") throw new UserError("This claim isn't waiting for a decision.");
    if (e.user_id === ctx.userId) throw new UserError("You can't decide your own claim. Ask your manager or an officer.");
    const emp = (await tx.query("SELECT e.name, c.name AS category FROM hr_employee e, expense_category c WHERE e.id = $1 AND c.id = $2", [e.employee_id, e.category_id])).rows[0];
    if (decision === "approve") await emit(tx, ctx, "approval.check", { entity: EXP, recordId: id, action: "approve", amount: e.amount, summary: `Expense ${e.number} for ${emp.name}` });
    // Listeners (the accounting glue) book the entry first, so the row returned below already carries it.
    if (decision === "approve") await emit(tx, ctx, "expenses.expense.approved", { expenseId: id, number: e.number, amount: e.amount, date: e.expense_date, description: e.description, categoryName: emp.category, employeeName: emp.name, payer: e.payer });
    const decided = { decided_by: ctx.userId, decided_at: new Date().toISOString(), decision_note: reason || null };
    if (decision === "refuse") return updateRow<Expense>(tx, ctx, catalogue, EXP, id, { state: "refused", ...decided });
    // The company already paid (card or bank), so there is nothing to pay back: approving settles it.
    if (e.payer === "company") return updateRow<Expense>(tx, ctx, catalogue, EXP, id, { state: "paid", paid_on: e.expense_date, paid_by: ctx.userId, ...decided });
    return updateRow<Expense>(tx, ctx, catalogue, EXP, id, { state: "approved", ...decided });
  }).catch(friendly);
}

/** Pay an approved claim back to the employee. With Accounting installed this also books the payment from the chosen bank or cash journal. */
export async function payExpense(ctx: Ctx, id: string, opts: { journalId?: string; date?: string } = {}): Promise<Expense> {
  const date = opts.date ? check(isoDate, opts.date, UserError) : new Date().toISOString().slice(0, 10);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, EXP, "pay", null);
    const e = await getRow<Expense>(tx, ctx, catalogue, EXP, id);
    if (e.payer === "company") throw new UserError("The company paid this one, so there is nothing to pay back.");
    if (e.state !== "approved") throw new UserError("Only an approved claim can be paid back.");
    const emp = (await tx.query("SELECT name FROM hr_employee WHERE id = $1", [e.employee_id])).rows[0];
    await emit(tx, ctx, "expenses.expense.paid", { expenseId: id, number: e.number, amount: e.amount, date, journalId: opts.journalId ?? null, employeeName: emp.name });
    return updateRow<Expense>(tx, ctx, catalogue, EXP, id, { state: "paid", paid_on: date, paid_by: ctx.userId });
  }).catch(friendly);
}

export interface ExpenseFilter {
  id?: string; q?: string; mine?: boolean; toDecide?: boolean; toPay?: boolean; states?: Expense["state"][]; employeeId?: string; categoryId?: string; from?: string; to?: string; page?: number; pageSize?: number;
  /** Claims of the people I manage. */ team?: boolean;
  /** Still open: not paid back and not refused. */ open?: boolean;
  payer?: Expense["payer"]; categoryIds?: string[];
  /** A split claim and its parts: the claim they came from (or the claim itself) and every part of it. */ splitFamily?: string;
  /** Field search terms (any of each list, ILIKE). */ employees?: string[]; categories?: string[]; departments?: string[]; descriptions?: string[];
}

export async function listExpenses(ctx: Ctx, f: ExpenseFilter = {}): Promise<{ rows: ExpenseRow[]; total: number; amount: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, EXP, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, EXP, "read");
    const params: unknown[] = [...scope.params];
    const w = ["TRUE"];
    if (f.id) w.push(`x.id = $${params.push(f.id)}`);
    if (f.mine) w.push(`x.user_id = $${params.push(ctx.userId)}`);
    if (f.toDecide) w.push(`x.state = 'submitted' AND x.user_id <> $${params.push(ctx.userId)}`);
    if (f.toPay) w.push("x.state = 'approved' AND x.payer = 'employee'");
    if (f.team) w.push(`e.manager_id IN (SELECT id FROM hr_employee WHERE user_id = $${params.push(ctx.userId)})`);
    if (f.open) w.push("x.state NOT IN ('paid', 'refused')");
    if (f.payer) w.push(`x.payer = $${params.push(f.payer)}`);
    if (f.splitFamily) { const r = `$${params.push(f.splitFamily)}`; w.push(`(x.id = ${r} OR x.split_from_id = ${r})`); }
    if (f.categoryIds?.length) w.push(`x.category_id = ANY($${params.push(f.categoryIds)}::uuid[])`);
    const like = (col: string, terms?: string[]) => {
      if (!terms?.length) return;
      w.push(`(${terms.map((v) => `${col} ILIKE $${params.push(`%${v.replace(/[\\%_]/g, "\\$&")}%`)}`).join(" OR ")})`);
    };
    like("e.name", f.employees); like("c.name", f.categories); like("d.name", f.departments); like("x.description", f.descriptions);
    if (f.states?.length) w.push(`x.state = ANY($${params.push(f.states)}::text[])`);
    if (f.employeeId) w.push(`x.employee_id = $${params.push(f.employeeId)}`);
    if (f.categoryId) w.push(`x.category_id = $${params.push(f.categoryId)}`);
    if (f.from) w.push(`x.expense_date >= $${params.push(f.from)}::date`);
    if (f.to) w.push(`x.expense_date <= $${params.push(f.to)}::date`);
    if (f.q?.trim()) {
      const q = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(x.description ILIKE ${q} OR x.number ILIKE ${q} OR e.name ILIKE ${q} OR c.name ILIKE ${q})`);
    }
    const size = Math.min(f.pageSize ?? 25, 200);
    const src = `(SELECT * FROM expense WHERE ${scope.sql}) x JOIN hr_employee e ON e.id = x.employee_id JOIN expense_category c ON c.id = x.category_id LEFT JOIN app_user u ON u.id = x.approver_id
      LEFT JOIN hr_department d ON d.id = e.department_id`;
    const rows = await tx.query(
      `SELECT x.id, x.number, x.employee_id, x.user_id, x.approver_id, x.category_id, x.description, x.expense_date::text, x.amount::text, x.state, x.submitted_at::text, x.decided_by, x.decided_at::text, x.decision_note,
              x.paid_on::text, x.paid_by, x.move_id, x.payment_move_id, x.created_by, x.created_at::text, x.updated_at::text, e.name AS employee_name, c.name AS category_name, u.name AS approver_name,
              x.payer, x.quantity::text, x.unit_price::text, x.notes, x.split_from_id, d.name AS department_name, c.unit_label,
              (SELECT count(*)::int FROM expense sp WHERE sp.split_from_id = x.id) AS split_count,
              EXISTS (SELECT 1 FROM file fl WHERE fl.entity = 'expenses.expense' AND fl.record_id = x.id AND fl.deleted_at IS NULL) AS has_receipt
         FROM ${src} WHERE ${w.join(" AND ")} ORDER BY x.expense_date DESC, x.created_at DESC, x.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const tot = await tx.query(`SELECT count(*)::int AS n, COALESCE(sum(x.amount), 0)::numeric(20,2)::text AS amount FROM ${src} WHERE ${w.join(" AND ")}`, params);
    return { rows: rows.rows as ExpenseRow[], total: tot.rows[0].n, amount: tot.rows[0].amount };
  });
}

export async function getExpense(ctx: Ctx, id: string): Promise<ExpenseRow> {
  const r = (await listExpenses(ctx, { id, pageSize: 1 })).rows[0];
  if (!r) throw new UserError("That claim doesn't exist.");
  return r;
}

/** The amounts in the reader's own claims at each step, for the header: still to send, waiting for a decision, and approved but not yet paid back. */
export async function myExpenseTotals(ctx: Ctx): Promise<{ toSubmit: string; waiting: string; toReimburse: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, EXP, "read");
    const r = (await tx.query(
      `SELECT COALESCE(sum(amount) FILTER (WHERE state = 'draft'), 0)::numeric(20,2)::text AS to_submit,
              COALESCE(sum(amount) FILTER (WHERE state = 'submitted'), 0)::numeric(20,2)::text AS waiting,
              COALESCE(sum(amount) FILTER (WHERE state = 'approved' AND payer = 'employee'), 0)::numeric(20,2)::text AS to_reimburse
         FROM expense WHERE user_id = $1`,
      [ctx.userId],
    )).rows[0];
    return { toSubmit: r.to_submit, waiting: r.waiting, toReimburse: r.to_reimburse };
  });
}

export type AnalysisBy = "category" | "employee" | "department" | "month" | "payer";
export interface AnalysisRow { label: string; count: number; to_submit: string; waiting: string; approved: string; paid: string; total: string }

/**
 * Amounts by kind, person, department, month or payer, for the claims this person may read, split by step. Refused claims are left out.
 * Sums are worked out in SQL and come back as strings.
 */
export async function expenseAnalysis(ctx: Ctx, by: AnalysisBy, f: { from?: string; to?: string } = {}): Promise<{ rows: AnalysisRow[]; total: AnalysisRow }> {
  const key = { category: "c.name", employee: "e.name", department: "COALESCE(d.name, '')", month: "to_char(x.expense_date, 'YYYY-MM')", payer: "x.payer" }[by];
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, EXP, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, EXP, "read");
    const params: unknown[] = [...scope.params];
    const w = ["x.state <> 'refused'"];
    if (f.from) w.push(`x.expense_date >= $${params.push(f.from)}::date`);
    if (f.to) w.push(`x.expense_date <= $${params.push(f.to)}::date`);
    const sums = `count(*)::int AS count,
      COALESCE(sum(x.amount) FILTER (WHERE x.state = 'draft'), 0)::numeric(20,2)::text AS to_submit,
      COALESCE(sum(x.amount) FILTER (WHERE x.state = 'submitted'), 0)::numeric(20,2)::text AS waiting,
      COALESCE(sum(x.amount) FILTER (WHERE x.state = 'approved'), 0)::numeric(20,2)::text AS approved,
      COALESCE(sum(x.amount) FILTER (WHERE x.state = 'paid'), 0)::numeric(20,2)::text AS paid,
      COALESCE(sum(x.amount), 0)::numeric(20,2)::text AS total`;
    const src = `(SELECT * FROM expense WHERE ${scope.sql}) x JOIN hr_employee e ON e.id = x.employee_id JOIN expense_category c ON c.id = x.category_id LEFT JOIN hr_department d ON d.id = e.department_id WHERE ${w.join(" AND ")}`;
    const rows = (await tx.query(`SELECT ${key} AS label, ${sums} FROM ${src} GROUP BY 1 ORDER BY sum(x.amount) DESC, 1`, params)).rows as AnalysisRow[];
    const total = (await tx.query(`SELECT '' AS label, ${sums} FROM ${src}`, params)).rows[0] as AnalysisRow;
    return { rows, total };
  });
}
