import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, isoDate, uuid } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const COMPONENT = "payroll.component";
const CONTRACT = "payroll.contract";
const RUN = "payroll.run";
const SLIP = "payroll.slip";

export interface Component { id: string; name: string; kind: "earning" | "deduction"; calc: "fixed" | "percent"; is_active: boolean }
export interface Contract { id: string; employee_id: string; basic: string; start_date: string; end_date: string | null; note: string | null; overtime_multiplier: string | null; created_at: string }
export interface ContractRow extends Contract { employee_name: string; lines: { component_id: string; name: string; kind: string; calc: string; value: string }[] }
export interface Run { id: string; number: string | null; month: string; status: "draft" | "confirmed" | "paid"; confirmed_at: string | null; paid_at: string | null; move_id: string | null; payment_move_id: string | null; created_at: string; updated_at: string }
export interface RunRow extends Run { slips: number; gross: string; deductions: string; net: string }
export interface SlipRow { id: string; run_id: string; employee_id: string; employee_name: string; month: string; number: string | null; status: Run["status"]; basic: string; earnings: string; unpaid_days: string; unpaid_deduction: string; gross: string; deductions: string; net: string; lines: { name: string; kind: "earning" | "deduction"; amount: string }[] }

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
      `SELECT p.name, p.kind, round(CASE p.calc WHEN 'fixed' THEN l.value ELSE $2::numeric * l.value / 100 END, 2)::text AS amount
         FROM pay_contract_line l JOIN pay_component p ON p.id = l.component_id WHERE l.contract_id = $1 AND p.is_active ORDER BY (p.kind = 'deduction'), p.name`,
      [c.id, c.basic],
    )).rows as { name: string; kind: "earning" | "deduction"; amount: string }[];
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
    await tx.query("INSERT INTO pay_slip_line (tenant_id, slip_id, seq, name, kind, amount) VALUES ($1,$2,$3,'Basic salary','earning',$4)", [ctx.tenantId, slip.id, ++seq, c.basic]);
    for (const p of parts) await tx.query("INSERT INTO pay_slip_line (tenant_id, slip_id, seq, name, kind, amount) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, slip.id, ++seq, p.name, p.kind, p.amount]);
    if (Number(ot.pay) > 0) await tx.query("INSERT INTO pay_slip_line (tenant_id, slip_id, seq, name, kind, amount) VALUES ($1,$2,$3,$4,'earning',$5)", [ctx.tenantId, slip.id, ++seq, `Overtime (${Number(ot.hours)} h at ${Number(c.ot_mult)}x)`, ot.pay]);
    if (Number(un.amount) > 0) await tx.query("INSERT INTO pay_slip_line (tenant_id, slip_id, seq, name, kind, amount) VALUES ($1,$2,$3,$4,'deduction',$5)", [ctx.tenantId, slip.id, ++seq, `Unpaid leave (${Number(un.days)} days)`, un.amount]);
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
    const number = await nextNumber(tx, ctx.tenantId, "payroll.run", "PAY");
    const row = await updateRow<Run>(tx, ctx, catalogue, RUN, id, { status: "confirmed", number, confirmed_at: new Date().toISOString() });
    await tx.query("UPDATE pay_slip SET status = 'confirmed' WHERE run_id = $1", [id]);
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

/** Payslips the person may see: all of them for payroll officers, only their own confirmed ones for everyone else. */
export async function listSlips(ctx: Ctx, f: { runId?: string; id?: string } = {}): Promise<SlipRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SLIP, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, SLIP, "read");
    const params: unknown[] = [...scope.params];
    const w = ["TRUE"];
    if (f.runId) w.push(`s.run_id = $${params.push(f.runId)}`);
    if (f.id) w.push(`s.id = $${params.push(f.id)}`);
    const rows = (await tx.query(
      `SELECT s.id, s.run_id, s.employee_id, e.name AS employee_name, r.month::text, r.number, s.status, s.basic::text, s.earnings::text, s.unpaid_days::text, s.unpaid_deduction::text, s.gross::text, s.deductions::text, s.net::text
         FROM (SELECT * FROM pay_slip WHERE ${scope.sql}) s JOIN pay_run r ON r.id = s.run_id JOIN hr_employee e ON e.id = s.employee_id WHERE ${w.join(" AND ")} ORDER BY r.month DESC, e.name`,
      params,
    )).rows as Omit<SlipRow, "lines">[];
    const out: SlipRow[] = [];
    for (const r of rows) out.push({ ...r, lines: (await tx.query("SELECT name, kind, amount::text FROM pay_slip_line WHERE slip_id = $1 ORDER BY seq", [r.id])).rows as SlipRow["lines"] });
    return out;
  });
}
