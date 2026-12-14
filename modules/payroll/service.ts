import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, isoDate, optionalText, uuid } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const COMPONENT = "payroll.component";
const CONTRACT = "payroll.contract";
const RUN = "payroll.run";
const SLIP = "payroll.slip";
const ADJUSTMENT = "payroll.adjustment";

export interface Component { id: string; name: string; kind: "earning" | "deduction"; calc: "fixed" | "percent"; is_active: boolean }
export interface Contract { id: string; employee_id: string; basic: string; start_date: string; end_date: string | null; note: string | null; overtime_multiplier: string | null; created_at: string }
export interface ContractRow extends Contract { employee_name: string; lines: { component_id: string; name: string; kind: string; calc: string; value: string }[] }
export interface Run { id: string; number: string | null; month: string; status: "draft" | "confirmed" | "paid"; confirmed_at: string | null; paid_at: string | null; move_id: string | null; payment_move_id: string | null; created_at: string; updated_at: string }
export interface RunRow extends Run { slips: number; gross: string; deductions: string; net: string }
export interface SlipLine { name: string; kind: "earning" | "deduction"; amount: string; quantity: string | null; rate: string | null; base: string | null; adjustment_id: string | null }
export interface SlipRow {
  id: string; run_id: string; employee_id: string; employee_name: string; department_name: string | null; month: string; number: string | null; status: Run["status"];
  basic: string; earnings: string; unpaid_days: string; unpaid_deduction: string; gross: string; deductions: string; net: string; overtime_hours: string; overtime_pay: string;
  /** Working days in the month (weekends and public holidays left out) and how many of them were paid. */
  work_days: number; paid_days: string;
  lines: SlipLine[];
}
export type SlipStatus = Run["status"];
export interface SlipFilter { runId?: string; id?: string; employeeId?: string; statuses?: SlipStatus[]; employees?: string[]; departments?: string[]; months?: string[] }
export interface Adjustment {
  id: string; employee_id: string; name: string; kind: "earning" | "deduction"; amount: string; start_month: string; recurring: boolean; total: string | null;
  state: "running" | "done"; note: string | null; created_at: string; updated_at: string;
}
export interface AdjustmentRow extends Adjustment { employee_name: string; paid: string; remaining: string | null; slips: number }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("That already exists.");
  if (pgCode(err) === "23503") throw new UserError("That is still in use.");
  throw err;
};

// ---------------------------------------------------------------- components

export const listComponents = (ctx: Ctx, includeInactive = false) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, COMPONENT, "read");
    return (await tx.query("SELECT id, name, kind, calc, is_active FROM pay_component WHERE ($1::boolean OR is_active) ORDER BY kind DESC, name", [includeInactive])).rows as Component[];
  });

export async function saveComponent(ctx: Ctx, input: { id?: string; name: string; kind?: "earning" | "deduction"; calc?: "fixed" | "percent"; isActive?: boolean }): Promise<Component> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a name.").max(80), kind: z.enum(["earning", "deduction"]).optional(), calc: z.enum(["fixed", "percent"]).optional(), isActive: z.boolean().optional() }), input, UserError);
  return withTenant(ctx.tenantId, (tx) => {
    const vals: Record<string, unknown> = { name: d.name };
    if (d.kind) vals.kind = d.kind;
    if (d.calc) vals.calc = d.calc;
    if (d.isActive !== undefined) vals.is_active = d.isActive;
    return d.id ? updateRow<Component>(tx, ctx, catalogue, COMPONENT, d.id, vals) : insertRow<Component>(tx, ctx, catalogue, COMPONENT, { kind: "earning", ...vals });
  }).catch(friendly);
}
export const deleteComponent = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, COMPONENT, id)).catch(friendly);

// ---------------------------------------------------------------- contracts

const contractInput = z.object({
  employeeId: uuid("Choose the employee."),
  basic: decimal({ int: 14, frac: 2, message: "Enter the monthly basic salary like 30000.00." }),
  startDate: isoDate,
  endDate: z.union([isoDate, z.literal(""), z.null()]).transform((v) => v || null).optional(),
  note: z.string().trim().max(500).optional(),
  /** Pay hours above the daily hours at this multiple of the hourly rate (2 = double). Empty: no overtime pay. */
  overtimeMultiplier: z.union([z.literal(""), z.null(), z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, "Enter the overtime rate as a number like 2 or 1.5.")]).transform((v) => (v === "" || v === null ? null : v)).refine((v) => v === null || (Number(v) > 0 && Number(v) <= 10), "The overtime rate must be more than 0 and at most 10.").optional(),
  lines: z.array(z.object({ componentId: uuid(), value: decimal({ int: 14, frac: 4, message: "Enter an amount or a percentage." }) })).max(30).optional(),
});
export type ContractInput = z.input<typeof contractInput>;

/** A person has at most one contract at any time. The new one may not overlap another (an open-ended contract runs until its end date is set). */
async function assertNoOverlap(tx: Tx, employeeId: string, start: string, end: string | null, exceptId?: string): Promise<void> {
  const r = await tx.query(
    "SELECT 1 FROM pay_contract WHERE employee_id = $1 AND ($4::uuid IS NULL OR id <> $4) AND daterange(start_date, COALESCE(end_date, 'infinity'::date), '[]') && daterange($2::date, COALESCE($3::date, 'infinity'::date), '[]') LIMIT 1",
    [employeeId, start, end, exceptId ?? null],
  );
  if (r.rowCount) throw new UserError("That overlaps another contract of the same person. End the earlier one first.");
}

async function writeLines(tx: Tx, ctx: Ctx, contractId: string, lines: { componentId: string; value: string }[]): Promise<void> {
  await tx.query("DELETE FROM pay_contract_line WHERE contract_id = $1", [contractId]);
  for (const l of lines) {
    const c = (await tx.query("SELECT is_active, calc FROM pay_component WHERE id = $1", [l.componentId])).rows[0];
    if (!c) throw new UserError("One of the components doesn't exist.");
    if (c.calc === "percent" && Number(l.value) > 100) throw new UserError("A percentage can't be more than 100.");
    await tx.query("INSERT INTO pay_contract_line (tenant_id, contract_id, component_id, value) VALUES ($1,$2,$3,$4)", [ctx.tenantId, contractId, l.componentId, l.value]);
  }
}

export async function createContract(ctx: Ctx, raw: ContractInput): Promise<Contract> {
  const d = check(contractInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CONTRACT, "create");
    await assertNoOverlap(tx, d.employeeId, d.startDate, d.endDate ?? null);
    const c = await insertRow<Contract>(tx, ctx, catalogue, CONTRACT, { employee_id: d.employeeId, basic: d.basic, start_date: d.startDate, end_date: d.endDate ?? null, note: d.note || null, overtime_multiplier: d.overtimeMultiplier ?? null, created_by: ctx.userId });
    await writeLines(tx, ctx, c.id, d.lines ?? []);
    return c;
  }).catch(friendly);
}

/** End a contract on a date (the last day it counts). Past pay runs are not affected. */
export async function endContract(ctx: Ctx, id: string, endDate: string): Promise<Contract> {
  const e = check(isoDate, endDate, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const c = await getRow<Contract>(tx, ctx, catalogue, CONTRACT, id);
    if (e < c.start_date) throw new UserError("The end date can't be before the start.");
    return updateRow<Contract>(tx, ctx, catalogue, CONTRACT, id, { end_date: e });
  });
}

export async function listContracts(ctx: Ctx, f: { employeeId?: string; activeOn?: string } = {}): Promise<ContractRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CONTRACT, "read");
    const rows = (await tx.query(
      `SELECT c.id, c.employee_id, c.basic::text, c.start_date::text, c.end_date::text, c.note, c.overtime_multiplier::text, c.created_at::text, e.name AS employee_name
         FROM pay_contract c JOIN hr_employee e ON e.id = c.employee_id
        WHERE ($1::uuid IS NULL OR c.employee_id = $1) AND ($2::date IS NULL OR (c.start_date <= $2::date AND (c.end_date IS NULL OR c.end_date >= $2::date))) ORDER BY e.name, c.start_date DESC`,
      [f.employeeId ?? null, f.activeOn ?? null],
    )).rows as (Contract & { employee_name: string })[];
    const out: ContractRow[] = [];
    for (const r of rows) {
      const lines = (await tx.query("SELECT l.component_id, p.name, p.kind, p.calc, l.value::text FROM pay_contract_line l JOIN pay_component p ON p.id = l.component_id WHERE l.contract_id = $1 ORDER BY p.kind DESC, p.name", [r.id])).rows;
      out.push({ ...r, lines });
    }
    return out;
  });
}

// ---------------------------------------------------------------- pay runs

const monthStart = (m: string): string => {
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(m) || Number.isNaN(Date.parse(`${m.slice(0, 7)}-01`))) throw new UserError("Choose a month.");
  return `${m.slice(0, 7)}-01`;
};

/**
 * Work out every payslip of a draft run, replacing what was there. A person gets one if they have a contract covering any day of the month.
 * Earnings and deductions come from the contract's components (a fixed amount, or a percentage of the basic); unpaid leave approved in the month
 * takes off basic / working days in the month for each day. All the arithmetic is done in the database in numeric.
 */
async function buildSlipsTx(tx: Tx, ctx: Ctx, runId: string, month: string): Promise<number> {
  await tx.query("DELETE FROM pay_slip WHERE run_id = $1", [runId]);
  const contracts = (await tx.query(
    `SELECT c.id, c.employee_id, e.user_id, c.basic::text AS basic, c.overtime_multiplier::text AS ot_mult FROM pay_contract c JOIN hr_employee e ON e.id = c.employee_id
      WHERE c.start_date < ($1::date + interval '1 month') AND (c.end_date IS NULL OR c.end_date >= $1::date) AND e.state = 'active' ORDER BY e.name`,
    [month],
  )).rows as { id: string; employee_id: string; user_id: string | null; basic: string; ot_mult: string | null }[];
  for (const c of contracts) {
    const parts = (await tx.query(
      `SELECT p.name, p.kind, round(CASE p.calc WHEN 'fixed' THEN l.value ELSE $2::numeric * l.value / 100 END, 2)::text AS amount,
              CASE p.calc WHEN 'percent' THEN l.value::text END AS rate, CASE p.calc WHEN 'percent' THEN $2::text END AS base, NULL::text AS adjustment_id
         FROM pay_contract_line l JOIN pay_component p ON p.id = l.component_id WHERE l.contract_id = $1 AND p.is_active ORDER BY (p.kind = 'deduction'), p.name`,
      [c.id, c.basic],
    )).rows as { name: string; kind: "earning" | "deduction"; amount: string; rate: string | null; base: string | null; adjustment_id: string | null }[];
    // Adjustments running for this person from this month or before: a one-off one that no confirmed slip has taken yet, or a recurring one,
    // capped at what is left of its total. Paid so far counts confirmed and paid slips only, so a draft run never counts itself.
    const adj = (await tx.query(
      `SELECT a.name, a.kind, NULL::text AS rate, NULL::text AS base, a.id AS adjustment_id,
              (CASE WHEN a.total IS NULL THEN a.amount ELSE LEAST(a.amount, a.total - COALESCE(p.paid, 0)) END)::numeric(20,2)::text AS amount
         FROM pay_adjustment a
         LEFT JOIN LATERAL (SELECT sum(l.amount) AS paid, count(*) AS n FROM pay_slip_line l JOIN pay_slip s ON s.id = l.slip_id WHERE l.adjustment_id = a.id AND s.status <> 'draft') p ON true
        WHERE a.employee_id = $1 AND a.state = 'running' AND a.start_month <= $2::date
          AND (a.recurring OR COALESCE(p.n, 0) = 0)
          AND (a.total IS NULL OR a.total - COALESCE(p.paid, 0) > 0)
        ORDER BY a.kind DESC, a.start_month, a.name`,
      [c.employee_id, month],
    )).rows as typeof parts;
    parts.push(...adj);
    const un = (await tx.query(
      `WITH wd AS (
         SELECT count(*)::numeric AS n FROM generate_series($1::date, ($1::date + interval '1 month - 1 day')::date, interval '1 day') d
          WHERE extract(dow FROM d)::int <> ALL (COALESCE((SELECT weekend FROM hr_setting LIMIT 1), '{5,6}')) AND NOT EXISTS (SELECT 1 FROM hr_holiday h WHERE h.day = d::date)
       ), lv AS (
         SELECT COALESCE(sum(l.days), 0) AS days FROM hr_leave l JOIN hr_leave_type t ON t.id = l.type_id
          WHERE l.employee_id = $2 AND l.state = 'approved' AND NOT t.paid AND l.date_from >= $1::date AND l.date_from < ($1::date + interval '1 month')
       )
       SELECT lv.days::text AS days, LEAST(round($3::numeric / GREATEST(wd.n, 1) * lv.days, 2), $3::numeric)::text AS amount FROM wd, lv`,
      [month, c.employee_id, c.basic],
    )).rows[0] as { days: string; amount: string };
    // Overtime: hours above the company's daily hours (added per calendar day, closed check-ins only) at the hourly rate times the contract's multiplier.
    const ot = c.ot_mult === null ? { hours: "0", pay: "0" } : (await tx.query(
      `WITH std AS (SELECT COALESCE((SELECT work_hours FROM hr_setting LIMIT 1), 8) AS h),
            wd AS (
              SELECT count(*)::numeric AS n FROM generate_series($1::date, ($1::date + interval '1 month - 1 day')::date, interval '1 day') d
               WHERE extract(dow FROM d)::int <> ALL (COALESCE((SELECT weekend FROM hr_setting LIMIT 1), '{5,6}')) AND NOT EXISTS (SELECT 1 FROM hr_holiday h WHERE h.day = d::date)
            ),
            day AS (
              SELECT (a.check_in AT TIME ZONE 'UTC')::date AS d, sum(extract(epoch FROM (a.check_out - a.check_in)) / 3600.0) AS h
                FROM hr_attendance a WHERE a.employee_id = $2 AND a.check_out IS NOT NULL AND a.check_in >= $1::date AND a.check_in < ($1::date + interval '1 month') GROUP BY 1
            ),
            hrs AS (SELECT round(COALESCE(sum(GREATEST(day.h - std.h, 0)), 0), 2) AS h FROM day, std)
       SELECT hrs.h::text AS hours, round($3::numeric / GREATEST(wd.n * std.h, 1) * hrs.h * $4::numeric, 2)::text AS pay FROM hrs, wd, std`,
      [month, c.employee_id, c.basic, c.ot_mult],
    )).rows[0] as { hours: string; pay: string };
    const money = (await tx.query(
      `SELECT (COALESCE(sum(x::numeric) FILTER (WHERE k = 'earning'), 0) + $3::numeric)::numeric(20,2)::text AS earnings, COALESCE(sum(x::numeric) FILTER (WHERE k = 'deduction'), 0)::numeric(20,2)::text AS deductions
         FROM unnest($1::text[], $2::text[]) AS t(k, x)`,
      [parts.map((p) => p.kind), parts.map((p) => p.amount), ot.pay],
    )).rows[0] as { earnings: string; deductions: string };
    const slip = (await tx.query(
      `INSERT INTO pay_slip (tenant_id, run_id, employee_id, user_id, contract_id, basic, earnings, unpaid_days, unpaid_deduction, gross, deductions, net, overtime_hours, overtime_pay)
       VALUES ($1,$2,$3,$4,$5,$6::numeric,$7::numeric,$8::numeric,$9::numeric,
               ($6::numeric + $7::numeric - $9::numeric), $10::numeric, ($6::numeric + $7::numeric - $9::numeric - $10::numeric), $11::numeric, $12::numeric) RETURNING id`,
      [ctx.tenantId, runId, c.employee_id, c.user_id, c.id, c.basic, money.earnings, un.days, un.amount, money.deductions, ot.hours, ot.pay],
    )).rows[0];
    let seq = 0;
    const line = (name: string, kind: string, amount: string, more: { quantity?: string | null; rate?: string | null; base?: string | null; adjustment_id?: string | null } = {}) =>
      tx.query("INSERT INTO pay_slip_line (tenant_id, slip_id, seq, name, kind, amount, quantity, rate, base, adjustment_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        [ctx.tenantId, slip.id, ++seq, name, kind, amount, more.quantity ?? null, more.rate ?? null, more.base ?? null, more.adjustment_id ?? null]);
    await line("Basic salary", "earning", c.basic);
    for (const p of parts) await line(p.name, p.kind, p.amount, { rate: p.rate, base: p.base, adjustment_id: p.adjustment_id });
    if (Number(ot.pay) > 0) await line(`Overtime (${Number(ot.hours)} h at ${Number(c.ot_mult)}x)`, "earning", ot.pay, { quantity: ot.hours, rate: String(Number(c.ot_mult) * 100) });
    if (Number(un.amount) > 0) await line(`Unpaid leave (${Number(un.days)} days)`, "deduction", un.amount, { quantity: un.days, base: c.basic });
  }
  return contracts.length;
}

export async function createRun(ctx: Ctx, monthInput: string): Promise<Run> {
  const month = monthStart(monthInput);
  return withTenant(ctx.tenantId, async (tx) => {
    const run = await insertRow<Run>(tx, ctx, catalogue, RUN, { month, created_by: ctx.userId });
    const n = await buildSlipsTx(tx, ctx, run.id, month);
    if (n === 0) throw new UserError("Nobody has a contract covering that month.");
    return run;
  }).catch((e) => {
    if (uniqueViolation(e) !== null) throw new UserError("There is already a pay run for that month.");
    return friendly(e);
  });
}

/** Work the payslips out again (after a contract, leave or component changed). Only for a draft run. */
export async function recomputeRun(ctx: Ctx, id: string): Promise<number> {
  return withTenant(ctx.tenantId, async (tx) => {
    const r = await getRow<Run>(tx, ctx, catalogue, RUN, id);
    if (r.status !== "draft") throw new UserError("Only a draft run can be worked out again.");
    return buildSlipsTx(tx, ctx, id, r.month.slice(0, 10));
  });
}

/** Freeze the run: payslips can no longer change, people can see theirs, and accounting books the cost (the glue module listens). */
export async function confirmRun(ctx: Ctx, id: string): Promise<Run> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, RUN, "confirm", null);
    const r = await getRow<Run>(tx, ctx, catalogue, RUN, id);
    if (r.status !== "draft") throw new UserError("This run is already confirmed.");
    const t = (await tx.query("SELECT count(*)::int AS n, COALESCE(sum(gross), 0)::numeric(20,2)::text AS gross, COALESCE(sum(deductions), 0)::numeric(20,2)::text AS deductions, COALESCE(sum(net), 0)::numeric(20,2)::text AS net FROM pay_slip WHERE run_id = $1", [id])).rows[0];
    if (t.n === 0) throw new UserError("There are no payslips in this run.");
    // Two draft runs can each hold the same adjustment. Confirm one at a time and check the adjustment lines against what other runs have already
    // paid, so a one-off amount is never paid twice and a capped one never goes past its total.
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('payroll.confirm:' || $1))", [ctx.tenantId]);
    const stale = (await tx.query(
      `SELECT 1 FROM pay_slip_line l JOIN pay_slip s ON s.id = l.slip_id JOIN pay_adjustment a ON a.id = l.adjustment_id
         LEFT JOIN LATERAL (SELECT sum(l2.amount) AS paid, count(*) AS n FROM pay_slip_line l2 JOIN pay_slip s2 ON s2.id = l2.slip_id
                             WHERE l2.adjustment_id = a.id AND s2.status <> 'draft') p ON true
        WHERE s.run_id = $1
          AND (a.state <> 'running' OR (NOT a.recurring AND COALESCE(p.n, 0) > 0) OR (a.total IS NOT NULL AND COALESCE(p.paid, 0) + l.amount > a.total))
        LIMIT 1`,
      [id],
    )).rowCount;
    if (stale) throw new UserError("Another run has already paid some adjustments in this run. Work the run out again, then confirm it.");
    const number = await nextNumber(tx, ctx.tenantId, "payroll.run", "PAY");
    const row = await updateRow<Run>(tx, ctx, catalogue, RUN, id, { status: "confirmed", number, confirmed_at: new Date().toISOString() });
    await tx.query("UPDATE pay_slip SET status = 'confirmed' WHERE run_id = $1", [id]);
    await tx.query(
      `UPDATE pay_adjustment a SET state = 'done', updated_at = now()
        WHERE a.state = 'running' AND a.id IN (SELECT l.adjustment_id FROM pay_slip_line l JOIN pay_slip s ON s.id = l.slip_id WHERE s.run_id = $1)
          AND (NOT a.recurring OR (a.total IS NOT NULL AND a.total <= (SELECT sum(l.amount) FROM pay_slip_line l JOIN pay_slip s ON s.id = l.slip_id WHERE l.adjustment_id = a.id AND s.status <> 'draft')))`,
      [id],
    );
    await emit(tx, ctx, "payroll.run.confirmed", { runId: id, number, month: r.month.slice(0, 10), gross: t.gross, deductions: t.deductions, net: t.net });
    return row;
  });
}

/** Mark the run paid (the money has gone to the staff). Accounting books it out of the bank or cash journal named. */
export async function payRun(ctx: Ctx, id: string, input: { journalId?: string; date?: string } = {}): Promise<Run> {
  const date = input.date ? check(isoDate, input.date, UserError) : new Date().toISOString().slice(0, 10);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, RUN, "pay", null);
    const r = await getRow<Run>(tx, ctx, catalogue, RUN, id);
    if (r.status !== "confirmed") throw new UserError(r.status === "paid" ? "This run is already paid." : "Confirm the run before paying it.");
    const net = (await tx.query("SELECT COALESCE(sum(net), 0)::numeric(20,2)::text AS n FROM pay_slip WHERE run_id = $1", [id])).rows[0].n as string;
    const row = await updateRow<Run>(tx, ctx, catalogue, RUN, id, { status: "paid", paid_at: new Date().toISOString() });
    await tx.query("UPDATE pay_slip SET status = 'paid' WHERE run_id = $1", [id]);
    await emit(tx, ctx, "payroll.run.paid", { runId: id, number: r.number, month: r.month.slice(0, 10), net, date, journalId: input.journalId ?? null });
    return row;
  });
}

export async function deleteRun(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const r = await getRow<Run>(tx, ctx, catalogue, RUN, id);
    if (r.status !== "draft") throw new UserError("Only a draft run can be deleted.");
    await deleteRow(tx, ctx, catalogue, RUN, id);
  });
}

export async function listRuns(ctx: Ctx): Promise<RunRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RUN, "read");
    return (await tx.query(
      `SELECT r.id, r.number, r.month::text, r.status, r.confirmed_at::text, r.paid_at::text, r.move_id, r.payment_move_id, r.created_at::text, r.updated_at::text,
              (SELECT count(*)::int FROM pay_slip s WHERE s.run_id = r.id) AS slips,
              COALESCE((SELECT sum(gross) FROM pay_slip s WHERE s.run_id = r.id), 0)::numeric(20,2)::text AS gross,
              COALESCE((SELECT sum(deductions) FROM pay_slip s WHERE s.run_id = r.id), 0)::numeric(20,2)::text AS deductions,
              COALESCE((SELECT sum(net) FROM pay_slip s WHERE s.run_id = r.id), 0)::numeric(20,2)::text AS net
         FROM pay_run r ORDER BY r.month DESC`,
    )).rows as RunRow[];
  });
}

const likeAny = (col: string, params: unknown[], terms: string[]) => `(${terms.map((x) => `${col} ILIKE $${params.push(`%${x.replace(/[\\%_]/g, (m) => `\\${m}`)}%`)}`).join(" OR ")})`;

/** The FROM and WHERE shared by the payslip list and its totals: the person's read scope plus the search. */
async function slipSource(tx: Tx, ctx: Ctx, f: SlipFilter): Promise<{ sql: string; where: string; params: unknown[] }> {
  await assertCan(tx, ctx, catalogue, SLIP, "read");
  const scope = await scopedWhere(tx, ctx, catalogue, SLIP, "read");
  const params: unknown[] = [...scope.params];
  const w = ["TRUE"];
  if (f.runId) w.push(`s.run_id = $${params.push(f.runId)}`);
  if (f.id) w.push(`s.id = $${params.push(f.id)}`);
  if (f.employeeId) w.push(`s.employee_id = $${params.push(f.employeeId)}`);
  if (f.statuses?.length) w.push(`s.status = ANY($${params.push(f.statuses)}::text[])`);
  if (f.employees?.length) w.push(likeAny("e.name", params, f.employees));
  if (f.departments?.length) w.push(likeAny("d.name", params, f.departments));
  if (f.months?.length) w.push(likeAny("to_char(r.month, 'YYYY-MM')", params, f.months));
  return {
    sql: `(SELECT * FROM pay_slip WHERE ${scope.sql}) s JOIN pay_run r ON r.id = s.run_id JOIN hr_employee e ON e.id = s.employee_id
          LEFT JOIN hr_department d ON d.id = e.department_id`,
    where: w.join(" AND "),
    params,
  };
}

/** Payslips the person may see: all of them for payroll officers, only their own confirmed ones for everyone else. */
export async function listSlips(ctx: Ctx, f: SlipFilter = {}): Promise<SlipRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    const src = await slipSource(tx, ctx, f);
    const rows = (await tx.query(
      `SELECT s.id, s.run_id, s.employee_id, e.name AS employee_name, d.name AS department_name, r.month::text, r.number, s.status, s.basic::text, s.earnings::text,
              s.unpaid_days::text, s.unpaid_deduction::text, s.gross::text, s.deductions::text, s.net::text, s.overtime_hours::text, s.overtime_pay::text,
              wd.n AS work_days, GREATEST(wd.n - s.unpaid_days, 0)::text AS paid_days
         FROM ${src.sql}
         CROSS JOIN LATERAL (
           SELECT count(*)::int AS n FROM generate_series(r.month, (r.month + interval '1 month - 1 day')::date, interval '1 day') g
            WHERE extract(dow FROM g)::int <> ALL (COALESCE((SELECT weekend FROM hr_setting LIMIT 1), '{5,6}')) AND NOT EXISTS (SELECT 1 FROM hr_holiday h WHERE h.day = g::date)
         ) wd
        WHERE ${src.where} ORDER BY r.month DESC, e.name`,
      src.params,
    )).rows as Omit<SlipRow, "lines">[];
    const out: SlipRow[] = [];
    for (const r of rows) {
      out.push({ ...r, lines: (await tx.query("SELECT name, kind, amount::text, quantity::text, rate::text, base::text, adjustment_id FROM pay_slip_line WHERE slip_id = $1 ORDER BY seq", [r.id])).rows as SlipLine[] });
    }
    return out;
  });
}

export type SlipGroup = "month" | "employee" | "department" | "status";
/** Gross, deductions and net of the payslips a search finds, in total (key null) or per group, added up in the database. */
export async function slipTotals(ctx: Ctx, f: SlipFilter = {}, by?: SlipGroup): Promise<{ key: string | null; count: number; gross: string; deductions: string; net: string }[]> {
  const keyExpr = { month: "to_char(r.month, 'YYYY-MM')", employee: "e.name", department: "d.name", status: "s.status" } as const;
  return withTenant(ctx.tenantId, async (tx) => {
    const src = await slipSource(tx, ctx, f);
    const key = by ? keyExpr[by] : "NULL::text";
    return (await tx.query(
      `SELECT ${key} AS key, count(*)::int AS count, COALESCE(sum(s.gross), 0)::numeric(20,2)::text AS gross,
              COALESCE(sum(s.deductions), 0)::numeric(20,2)::text AS deductions, COALESCE(sum(s.net), 0)::numeric(20,2)::text AS net
         FROM ${src.sql} WHERE ${src.where} GROUP BY 1`,
      src.params,
    )).rows as { key: string | null; count: number; gross: string; deductions: string; net: string }[];
  });
}

// ---------------------------------------------------------------- adjustments

const adjustmentInput = z.object({
  employeeId: uuid("Choose the employee."),
  name: z.string().trim().min(1, "Give the adjustment a name.").max(80),
  kind: z.enum(["earning", "deduction"]),
  amount: decimal({ int: 18, frac: 2, min: "positive", message: "Enter the amount for each payslip." }),
  startMonth: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/, "Choose the first month."),
  recurring: z.boolean().default(false),
  total: z.union([z.literal(""), z.null(), decimal({ int: 18, frac: 2, min: "positive", message: "Enter the total, or leave it empty." })]).optional(),
  note: optionalText(500),
});
export type AdjustmentInput = z.input<typeof adjustmentInput>;

/** Adjustments with what has been paid (confirmed and paid slips) and what is left of a total. Officers only. */
export async function listAdjustments(ctx: Ctx, f: { employeeId?: string; state?: Adjustment["state"]; id?: string } = {}): Promise<AdjustmentRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ADJUSTMENT, "read");
    return (await tx.query(
      `SELECT a.id, a.employee_id, e.name AS employee_name, a.name, a.kind, a.amount::text, a.start_month::text, a.recurring, a.total::text, a.state, a.note, a.created_at::text, a.updated_at::text,
              COALESCE(p.paid, 0)::numeric(20,2)::text AS paid, (a.total - COALESCE(p.paid, 0))::numeric(20,2)::text AS remaining, COALESCE(p.n, 0)::int AS slips
         FROM pay_adjustment a JOIN hr_employee e ON e.id = a.employee_id
         LEFT JOIN LATERAL (SELECT sum(l.amount) AS paid, count(*) AS n FROM pay_slip_line l JOIN pay_slip s ON s.id = l.slip_id WHERE l.adjustment_id = a.id AND s.status <> 'draft') p ON true
        WHERE ($1::uuid IS NULL OR a.employee_id = $1) AND ($2::text IS NULL OR a.state = $2) AND ($3::uuid IS NULL OR a.id = $3)
        ORDER BY (a.state = 'done'), e.name, a.start_month DESC`,
      [f.employeeId ?? null, f.state ?? null, f.id ?? null],
    )).rows as AdjustmentRow[];
  });
}

/** Add or change an adjustment. Once a confirmed payslip has taken it, only its name, note and (for a recurring one) total can change. */
export async function saveAdjustment(ctx: Ctx, input: AdjustmentInput & { id?: string }): Promise<Adjustment> {
  const d = check(adjustmentInput, input, UserError);
  const startMonth = monthStart(d.startMonth);
  if (d.total && !d.recurring) throw new UserError("Only a monthly adjustment can have a total.");
  return withTenant(ctx.tenantId, async (tx) => {
    if (d.total) {
      const ok = (await tx.query("SELECT $1::numeric >= $2::numeric AS ok", [d.total, d.amount])).rows[0].ok as boolean;
      if (!ok) throw new UserError("The total can't be less than the monthly amount.");
    }
    const cols = { employee_id: d.employeeId, name: d.name, kind: d.kind, amount: d.amount, start_month: startMonth, recurring: d.recurring, total: d.total || null, note: d.note || null };
    if (!input.id) return insertRow<Adjustment>(tx, ctx, catalogue, ADJUSTMENT, { ...cols, created_by: ctx.userId });
    const old = await getRow<Adjustment>(tx, ctx, catalogue, ADJUSTMENT, input.id);
    const used = (await tx.query("SELECT count(*)::int AS n FROM pay_slip_line l JOIN pay_slip s ON s.id = l.slip_id WHERE l.adjustment_id = $1 AND s.status <> 'draft'", [old.id])).rows[0].n as number;
    if (used > 0) {
      const same = (await tx.query("SELECT $1::uuid = $2::uuid AND $3 = $4 AND $5::numeric = $6::numeric AND $7::date = $8::date AND $9::boolean = $10::boolean AS same",
        [old.employee_id, d.employeeId, old.kind, d.kind, old.amount, d.amount, old.start_month, startMonth, old.recurring, d.recurring])).rows[0].same as boolean;
      if (!same) throw new UserError("Payslips have already used this adjustment. Change only its name, note or total, or end it and add a new one.");
    }
    const row = await updateRow<Adjustment>(tx, ctx, catalogue, ADJUSTMENT, old.id, { ...cols });
    // Raising the total of a finished one starts it again.
    if (row.state === "done" && row.total) {
      const left = (await tx.query("SELECT $1::numeric > COALESCE((SELECT sum(l.amount) FROM pay_slip_line l JOIN pay_slip s ON s.id = l.slip_id WHERE l.adjustment_id = $2 AND s.status <> 'draft'), 0) AS left", [row.total, row.id])).rows[0].left as boolean;
      if (left) return updateRow<Adjustment>(tx, ctx, catalogue, ADJUSTMENT, row.id, { state: "running" });
    }
    return row;
  }).catch(friendly);
}

/** Stop an adjustment (no further payslips take it), or start it again. */
export async function setAdjustmentState(ctx: Ctx, id: string, state: Adjustment["state"]): Promise<Adjustment> {
  return withTenant(ctx.tenantId, async (tx) => {
    const a = await getRow<Adjustment>(tx, ctx, catalogue, ADJUSTMENT, id);
    if (a.state === state) return a;
    return updateRow<Adjustment>(tx, ctx, catalogue, ADJUSTMENT, id, { state });
  });
}

export async function deleteAdjustment(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const a = await getRow<Adjustment>(tx, ctx, catalogue, ADJUSTMENT, id);
    const used = (await tx.query("SELECT count(*)::int AS n FROM pay_slip_line l JOIN pay_slip s ON s.id = l.slip_id WHERE l.adjustment_id = $1 AND s.status <> 'draft'", [a.id])).rows[0].n as number;
    if (used > 0) throw new UserError("Payslips have already used this adjustment. End it instead of deleting it.");
    await deleteRow(tx, ctx, catalogue, ADJUSTMENT, id);
  });
}
