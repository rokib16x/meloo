import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { getRow, insertRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, isoDate, percent, quantity, unitPrice, uuid } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { mapLedgerError, postSystemEntryTx, reverseSystemEntryTx, settingsTx } from "../accounting/service";

const PROJECT = "interior.project";
const QUOTE = "interior.quote";
const COST = "interior.cost";

export type ProjectStatus = "lead" | "quoted" | "active" | "handover" | "closed" | "cancelled";

export interface Project {
  id: string; outlet_id: string; number: string; name: string; client_id: string; site_address: string | null; status: ProjectStatus; manager_id: string | null;
  start_on: string | null; target_end_on: string | null; tag_value_id: string; contract_subtotal: string; contract_tax: string; accepted_quote_id: string | null; note: string | null;
}
export interface Quote {
  id: string; project_id: string; outlet_id: string; number: string; version: number; kind: "original" | "variation"; status: "draft" | "sent" | "accepted" | "rejected" | "superseded";
  valid_until: string | null; discount_pct: string; tax_rate: string; note: string | null; gross: string; subtotal: string; tax_total: string; total: string; est_cost: string;
  sent_at: string | null; accepted_at: string | null;
}
export interface QuoteLine { id: string; seq: number; description: string; unit: string; qty: string; unit_price: string; unit_cost: string; line_total: string; cost_total: string }
export interface QuotePhase { id: string; seq: number; name: string; days: number | null; lines: QuoteLine[]; total: string; cost: string }
export interface QuoteView extends Quote { project_number: string; project_name: string; phases: QuotePhase[]; margin: string; margin_pct: string }
export interface Phase {
  id: string; project_id: string; quote_id: string; seq: number; name: string; status: "planned" | "in_progress" | "done"; progress_pct: number; planned_days: number | null;
  planned_start: string | null; planned_end: string | null; done_on: string | null; contract_value: string; budget_cost: string; actual_cost?: string;
}
export interface Installment {
  id: string; project_id: string; quote_id: string; seq: number; label: string; trigger: "acceptance" | "phase_done" | "date" | "handover"; phase_id: string | null; phase_name: string | null;
  due_on: string | null; amount: string; status: "planned" | "invoiced" | "cancelled"; invoice_id: string | null; due: boolean;
}
export interface Cost {
  id: string; project_id: string; phase_id: string | null; cost_date: string; kind: "material" | "labour" | "subcontract" | "other"; description: string; amount: string;
  party_id: string | null; party_name: string | null; paid_via: "cash" | "bank"; phase_name: string | null; reversed_at: string | null;
}
export interface ProjectView extends Project {
  client_name: string; manager_name: string | null; phases: Phase[]; quotes: Quote[]; installments: Installment[]; costs: Cost[];
  cost_total: string; budget_total: string;
}

const sql = async (tx: Tx, expr: string, params: unknown[]): Promise<string> => (await tx.query(`SELECT (${expr})::text AS v`, params)).rows[0].v as string;

function friendly(err: unknown): never {
  const u = uniqueViolation(err) ?? "";
  if (u.includes("one_accepted_original")) throw new UserError("This project already has an accepted quotation. Use a variation for changes.");
  throw err;
}

// ---------------------------------------------------------------- projects

async function projectDimension(tx: Tx): Promise<string> {
  const r = await tx.query("INSERT INTO analytic_dimension (tenant_id, key, name) VALUES (app_tenant(), 'project', 'Project') ON CONFLICT (tenant_id, key) DO UPDATE SET key = EXCLUDED.key RETURNING id");
  return r.rows[0].id as string;
}

const projectInput = z.object({
  outletId: uuid("Choose the branch."),
  name: z.string().trim().min(1, "Name the project.").max(150),
  clientId: uuid("Choose the client."),
  siteAddress: z.string().trim().max(300).optional(),
  managerId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  startOn: isoDate.optional().or(z.literal("").transform(() => undefined)),
  targetEndOn: isoDate.optional().or(z.literal("").transform(() => undefined)),
  note: z.string().trim().max(1000).optional(),
});

/** Open a project (a lead). It gets its own tag in the "Project" category; every cost and invoice of the project carries it. */
export async function createProject(ctx: Ctx, raw: z.input<typeof projectInput>): Promise<Project> {
  const d = check(projectInput, raw, UserError);
  if (d.startOn && d.targetEndOn && d.startOn > d.targetEndOn) throw new UserError("The project can't end before it starts.");
  return withTenant(ctx.tenantId, async (tx) => {
    const c = await tx.query("SELECT is_customer, is_active, name FROM party WHERE id = $1", [d.clientId]);
    if (!c.rows[0] || !c.rows[0].is_active) throw new UserError("That client doesn't exist.");
    if (!c.rows[0].is_customer) throw new UserError(`${c.rows[0].name} isn't marked as a customer. Edit the contact first.`);
    const number = await nextNumber(tx, ctx.tenantId, "interior.project", "PRJ");
    const dim = await projectDimension(tx);
    const value = await tx.query("INSERT INTO analytic_value (tenant_id, dimension_id, code, name) VALUES (app_tenant(), $1, $2, $3) RETURNING id", [dim, number, `${number} · ${d.name}`]);
    return insertRow<Project>(tx, ctx, catalogue, PROJECT, {
      outlet_id: d.outletId, number, name: d.name, client_id: d.clientId, site_address: d.siteAddress || null, manager_id: d.managerId ?? null,
      start_on: d.startOn ?? null, target_end_on: d.targetEndOn ?? null, tag_value_id: value.rows[0].id, note: d.note || null, created_by: ctx.userId,
    });
  });
}

const TRANSITIONS: Record<ProjectStatus, ProjectStatus[]> = { lead: ["cancelled"], quoted: ["cancelled"], active: ["handover", "cancelled"], handover: ["active", "closed", "cancelled"], closed: [], cancelled: [] };

/** Move a project along: active, then handover, then closed. Closing needs every installment invoiced. */
export async function setProjectStatus(ctx: Ctx, id: string, to: ProjectStatus): Promise<Project> {
  return withTenant(ctx.tenantId, async (tx) => {
    const p = await getRow<Project>(tx, ctx, catalogue, PROJECT, id);
    await assertCanActAt(tx, ctx, catalogue, PROJECT, "manage", p.outlet_id);
    if (!TRANSITIONS[p.status].includes(to)) throw new UserError(`A ${p.status} project can't go to ${to}.`);
    if (to === "closed") {
      const open = await tx.query("SELECT count(*)::int AS n FROM int_installment WHERE project_id = $1 AND status = 'planned'", [id]);
      if (open.rows[0].n > 0) throw new UserError(`${open.rows[0].n} installment(s) haven't been invoiced yet. Invoice or cancel them first.`);
      const unfinished = await tx.query("SELECT count(*)::int AS n FROM int_phase WHERE project_id = $1 AND status <> 'done'", [id]);
      if (unfinished.rows[0].n > 0) throw new UserError("Some phases aren't finished yet.");
    }
    await tx.query("UPDATE int_project SET status = $2 WHERE id = $1", [id, to]);
    return getRow<Project>(tx, ctx, catalogue, PROJECT, id);
  });
}

export interface ProjectRow extends Project { client_name: string; quotes: number; phases_done: number; phases: number }

export async function listProjects(ctx: Ctx, f: { status?: ProjectStatus } = {}): Promise<ProjectRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PROJECT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, PROJECT, "read");
    const params = [...scope.params];
    const extra = f.status ? ` AND p.status = $${params.push(f.status)}` : "";
    const r = await tx.query(
      `SELECT p.*, p.start_on::text AS start_on, p.target_end_on::text AS target_end_on, p.contract_subtotal::text AS contract_subtotal, p.contract_tax::text AS contract_tax, c.name AS client_name,
              (SELECT count(*)::int FROM int_quote q WHERE q.project_id = p.id) AS quotes,
              (SELECT count(*)::int FROM int_phase f WHERE f.project_id = p.id AND f.status = 'done') AS phases_done,
              (SELECT count(*)::int FROM int_phase f WHERE f.project_id = p.id) AS phases
         FROM (SELECT * FROM int_project WHERE ${scope.sql}) p JOIN party c ON c.id = p.client_id WHERE true${extra} ORDER BY p.created_at DESC LIMIT 300`,
      params,
    );
    return r.rows;
  });
}

export async function getProject(ctx: Ctx, id: string): Promise<ProjectView> {
  return withTenant(ctx.tenantId, (tx) => projectViewTx(tx, ctx, id));
}

export async function projectViewTx(tx: Tx, ctx: Ctx, id: string): Promise<ProjectView> {
  const p = await getRow<Project>(tx, ctx, catalogue, PROJECT, id);
  const client = (await tx.query("SELECT name FROM party WHERE id = $1", [p.client_id])).rows[0]?.name as string;
  const manager = p.manager_id ? ((await tx.query("SELECT name FROM app_user WHERE id = $1", [p.manager_id])).rows[0]?.name as string | undefined) ?? null : null;
  const phases = (
    await tx.query(
      `SELECT f.id, f.project_id, f.quote_id, f.seq, f.name, f.status, f.progress_pct, f.planned_days, f.planned_start::text AS planned_start, f.planned_end::text AS planned_end, f.done_on::text AS done_on,
              f.contract_value::text AS contract_value, f.budget_cost::text AS budget_cost,
              COALESCE((SELECT sum(c.amount) FROM int_cost c WHERE c.phase_id = f.id AND c.reversed_at IS NULL), 0)::numeric(20, 2)::text AS actual_cost
         FROM int_phase f WHERE f.project_id = $1 ORDER BY f.seq`,
      [id],
    )
  ).rows as Phase[];
  const quotes = (await tx.query(`SELECT q.*, q.valid_until::text AS valid_until, q.gross::text AS gross, q.subtotal::text AS subtotal, q.tax_total::text AS tax_total, q.total::text AS total, q.est_cost::text AS est_cost, q.discount_pct::text AS discount_pct, q.tax_rate::text AS tax_rate FROM int_quote q WHERE q.project_id = $1 ORDER BY q.version DESC`, [id])).rows as Quote[];
  const installments = (
    await tx.query(
      `SELECT i.id, i.project_id, i.quote_id, i.seq, i.label, i.trigger, i.phase_id, f.name AS phase_name, i.due_on::text AS due_on, i.amount::text AS amount, i.status, i.invoice_id,
              (i.status = 'planned' AND (i.trigger = 'acceptance' OR (i.trigger = 'phase_done' AND f.status = 'done') OR (i.trigger = 'date' AND i.due_on <= current_date) OR (i.trigger = 'handover' AND p.status IN ('handover', 'closed')))) AS due
         FROM int_installment i JOIN int_project p ON p.id = i.project_id LEFT JOIN int_phase f ON f.id = i.phase_id WHERE i.project_id = $1 ORDER BY i.seq`,
      [id],
    )
  ).rows as Installment[];
  const costs = (
    await tx.query(
      `SELECT c.id, c.project_id, c.phase_id, c.cost_date::text AS cost_date, c.kind, c.description, c.amount::text AS amount, c.party_id, pt.name AS party_name, c.paid_via, f.name AS phase_name, c.reversed_at::text AS reversed_at
         FROM int_cost c LEFT JOIN party pt ON pt.id = c.party_id LEFT JOIN int_phase f ON f.id = c.phase_id WHERE c.project_id = $1 ORDER BY c.cost_date DESC, c.created_at DESC`,
      [id],
    )
  ).rows as Cost[];
  const totals = (await tx.query("SELECT COALESCE(sum(amount) FILTER (WHERE reversed_at IS NULL), 0)::numeric(20, 2)::text AS c FROM int_cost WHERE project_id = $1", [id])).rows[0].c as string;
  const budget = (await tx.query("SELECT COALESCE(sum(budget_cost), 0)::numeric(20, 2)::text AS b FROM int_phase WHERE project_id = $1", [id])).rows[0].b as string;
  const norm = (d: string | Date | null) => (d === null ? null : typeof d === "string" ? d : new Date(d).toISOString().slice(0, 10));
  return { ...p, start_on: norm(p.start_on), target_end_on: norm(p.target_end_on), client_name: client, manager_name: manager, phases, quotes, installments, costs, cost_total: totals, budget_total: budget };
}

// ---------------------------------------------------------------- quotations

const lineInput = z.object({
  description: z.string().trim().min(1, "Describe every line.").max(300),
  unit: z.string().trim().min(1).max(20).default("lot"),
  qty: quantity,
  unitPrice: unitPrice,
  unitCost: unitPrice.default("0"),
});
const phaseInput = z.object({ name: z.string().trim().min(1, "Name every phase.").max(100), days: z.coerce.number().int().min(1).max(3650).optional().or(z.literal("").transform(() => undefined)), lines: z.array(lineInput).min(1, "Every phase needs at least one line.").max(300) });
const quoteInput = z.object({
  quoteId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  projectId: uuid("Choose the project."),
  kind: z.enum(["original", "variation"]).default("original"),
  validUntil: isoDate.optional().or(z.literal("").transform(() => undefined)),
  discountPct: percent.default("0"),
  taxRate: percent.default("0"),
  note: z.string().trim().max(2000).optional(),
  phases: z.array(phaseInput).min(1, "Add at least one phase.").max(40),
});
export type QuoteInput = z.input<typeof quoteInput>;

async function recomputeQuote(tx: Tx, quoteId: string): Promise<void> {
  await tx.query(
    `WITH t AS (SELECT COALESCE(sum(line_total), 0) AS gross, COALESCE(sum(cost_total), 0) AS cost FROM int_quote_line WHERE quote_id = $1),
          q AS (SELECT t.gross, t.cost, round(t.gross * (100 - z.discount_pct) / 100, 2) AS sub, z.tax_rate FROM t, int_quote z WHERE z.id = $1)
     UPDATE int_quote SET gross = q.gross, subtotal = q.sub, tax_total = round(q.sub * q.tax_rate / 100, 2), total = q.sub + round(q.sub * q.tax_rate / 100, 2), est_cost = q.cost FROM q WHERE int_quote.id = $1`,
    [quoteId],
  );
}

async function writePhases(tx: Tx, tenantId: string, quoteId: string, phases: z.output<typeof quoteInput>["phases"]): Promise<void> {
  let ps = 1;
  for (const p of phases) {
    const ph = await tx.query("INSERT INTO int_quote_phase (tenant_id, quote_id, seq, name, days) VALUES ($1,$2,$3,$4,$5) RETURNING id", [tenantId, quoteId, ps++, p.name, p.days ?? null]);
    let ls = 1;
    for (const l of p.lines) await tx.query("INSERT INTO int_quote_line (tenant_id, quote_id, phase_id, seq, description, unit, qty, unit_price, unit_cost) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [tenantId, quoteId, ph.rows[0].id, ls++, l.description, l.unit, l.qty, l.unitPrice, l.unitCost]);
  }
}

/** Create a quotation (a draft), or replace the contents of a draft. Phases hold lines; each line may carry the cost we expect, which becomes the phase's budget. */
export async function saveQuote(ctx: Ctx, raw: QuoteInput): Promise<Quote> {
  const d = check(quoteInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const p = await getRow<Project>(tx, ctx, catalogue, PROJECT, d.projectId);
    let quote: Quote;
    if (d.quoteId) {
      quote = await getRow<Quote>(tx, ctx, catalogue, QUOTE, d.quoteId);
      await assertCanActAt(tx, ctx, catalogue, QUOTE, "write", quote.outlet_id);
      if (quote.status !== "draft") throw new UserError("Only drafts can be changed. Revise the quotation to make a new version.");
      await tx.query("DELETE FROM int_quote_line WHERE quote_id = $1", [quote.id]);
      await tx.query("DELETE FROM int_quote_phase WHERE quote_id = $1", [quote.id]);
      await tx.query("UPDATE int_quote SET valid_until = $2, discount_pct = $3, tax_rate = $4, note = $5 WHERE id = $1", [quote.id, d.validUntil ?? null, d.discountPct, d.taxRate, d.note ?? null]);
    } else {
      if (["closed", "cancelled"].includes(p.status)) throw new UserError(`A ${p.status} project can't take a new quotation.`);
      if (d.kind === "variation") {
        if (!p.accepted_quote_id || !["active", "handover"].includes(p.status)) throw new UserError("A variation changes an accepted quotation. Accept the original quotation first.");
      } else if (p.accepted_quote_id) throw new UserError("This project already has an accepted quotation. Use a variation for changes.");
      const version = (await tx.query("SELECT COALESCE(max(version), 0) + 1 AS v FROM int_quote WHERE project_id = $1", [p.id])).rows[0].v as number;
      const number = await nextNumber(tx, ctx.tenantId, "interior.quote", "QT");
      quote = await insertRow<Quote>(tx, ctx, catalogue, QUOTE, { project_id: p.id, outlet_id: p.outlet_id, number, version, kind: d.kind, valid_until: d.validUntil ?? null, discount_pct: d.discountPct, tax_rate: d.taxRate, note: d.note ?? null, created_by: ctx.userId });
    }
    await writePhases(tx, ctx.tenantId, quote.id, d.phases);
    await recomputeQuote(tx, quote.id);
    return (await getQuoteTx(tx, ctx, quote.id)) as Quote;
  }).catch(friendly);
}

export async function getQuote(ctx: Ctx, id: string): Promise<QuoteView> {
  return withTenant(ctx.tenantId, (tx) => getQuoteTx(tx, ctx, id));
}

async function getQuoteTx(tx: Tx, ctx: Ctx, id: string): Promise<QuoteView> {
  const q = await getRow<Quote>(tx, ctx, catalogue, QUOTE, id);
  const head = (await tx.query("SELECT q.gross::text AS gross, q.subtotal::text AS subtotal, q.tax_total::text AS tax_total, q.total::text AS total, q.est_cost::text AS est_cost, q.discount_pct::text AS discount_pct, q.tax_rate::text AS tax_rate, q.valid_until::text AS valid_until, p.number AS project_number, p.name AS project_name FROM int_quote q JOIN int_project p ON p.id = q.project_id WHERE q.id = $1", [id])).rows[0];
  const phases = (
    await tx.query(
      `SELECT f.id, f.seq, f.name, f.days, COALESCE(sum(l.line_total), 0)::numeric(20, 2)::text AS total, COALESCE(sum(l.cost_total), 0)::numeric(20, 2)::text AS cost,
              COALESCE(json_agg(json_build_object('id', l.id, 'seq', l.seq, 'description', l.description, 'unit', l.unit, 'qty', l.qty::text, 'unit_price', l.unit_price::text, 'unit_cost', l.unit_cost::text, 'line_total', l.line_total::text, 'cost_total', l.cost_total::text) ORDER BY l.seq) FILTER (WHERE l.id IS NOT NULL), '[]') AS lines
         FROM int_quote_phase f LEFT JOIN int_quote_line l ON l.phase_id = f.id WHERE f.quote_id = $1 GROUP BY f.id ORDER BY f.seq`,
      [id],
    )
  ).rows as QuotePhase[];
  const margin = await sql(tx, "$1::numeric - $2::numeric", [head.subtotal, head.est_cost]);
  const marginPct = Number(head.subtotal) > 0 ? await sql(tx, "round(($1::numeric / $2::numeric) * 100, 1)", [margin, head.subtotal]) : "0";
  return { ...q, ...head, phases, margin, margin_pct: marginPct };
}

/** Send a quotation to the client. It is frozen, and any earlier sent version is superseded. */
export async function sendQuote(ctx: Ctx, id: string): Promise<Quote> {
  return withTenant(ctx.tenantId, async (tx) => {
    const q = await getRow<Quote>(tx, ctx, catalogue, QUOTE, id);
    await assertCanActAt(tx, ctx, catalogue, QUOTE, "send", q.outlet_id);
    if (q.status !== "draft") throw new UserError("Only a draft can be sent.");
    if (Number(q.subtotal) <= 0) throw new UserError("The quotation totals zero. Price its lines.");
    await tx.query("UPDATE int_quote SET status = 'superseded' WHERE project_id = $1 AND kind = $2 AND status = 'sent'", [q.project_id, q.kind]);
    await tx.query("UPDATE int_quote SET status = 'sent', sent_at = now() WHERE id = $1", [id]);
    await tx.query("UPDATE int_project SET status = 'quoted' WHERE id = $1 AND status = 'lead'", [q.project_id]);
    return getRow<Quote>(tx, ctx, catalogue, QUOTE, id);
  });
}

/** Start a new draft version from a sent, rejected or superseded quotation, so changes the client asks for don't touch what they saw. */
export async function reviseQuote(ctx: Ctx, id: string): Promise<Quote> {
  return withTenant(ctx.tenantId, async (tx) => {
    const old = await getQuoteTx(tx, ctx, id);
    await assertCanActAt(tx, ctx, catalogue, QUOTE, "write", old.outlet_id);
    if (old.status === "draft" || old.status === "accepted") throw new UserError("Revise a quotation the client has seen and not accepted.");
    const p = await getRow<Project>(tx, ctx, catalogue, PROJECT, old.project_id);
    if (old.kind === "original" && p.accepted_quote_id) throw new UserError("This project already has an accepted quotation.");
    const version = (await tx.query("SELECT COALESCE(max(version), 0) + 1 AS v FROM int_quote WHERE project_id = $1", [p.id])).rows[0].v as number;
    const number = await nextNumber(tx, ctx.tenantId, "interior.quote", "QT");
    const q = await insertRow<Quote>(tx, ctx, catalogue, QUOTE, { project_id: p.id, outlet_id: p.outlet_id, number, version, kind: old.kind, valid_until: null, discount_pct: old.discount_pct, tax_rate: old.tax_rate, note: old.note, created_by: ctx.userId });
    await writePhases(tx, ctx.tenantId, q.id, old.phases.map((f) => ({ name: f.name, days: f.days ?? undefined, lines: f.lines.map((l) => ({ description: l.description, unit: l.unit, qty: l.qty, unitPrice: l.unit_price, unitCost: l.unit_cost })) })));
    await recomputeQuote(tx, q.id);
    return getRow<Quote>(tx, ctx, catalogue, QUOTE, q.id);
  });
}

export async function rejectQuote(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const q = await getRow<Quote>(tx, ctx, catalogue, QUOTE, id);
    await assertCanActAt(tx, ctx, catalogue, QUOTE, "send", q.outlet_id);
    if (q.status !== "sent") throw new UserError("Only a quotation that was sent can be rejected.");
    await tx.query("UPDATE int_quote SET status = 'rejected' WHERE id = $1", [id]);
  });
}

const acceptInput = z.object({
  quoteId: uuid("Choose the quotation."),
  startOn: isoDate.optional().or(z.literal("").transform(() => undefined)),
  installments: z
    .array(z.object({
      label: z.string().trim().min(1, "Name every installment.").max(100),
      pct: percent,
      trigger: z.enum(["acceptance", "phase_done", "date", "handover"]),
      phaseSeq: z.coerce.number().int().min(1).optional().or(z.literal("").transform(() => undefined)),
      dueOn: isoDate.optional().or(z.literal("").transform(() => undefined)),
    }))
    .max(20)
    .default([]),
});
export type AcceptInput = z.input<typeof acceptInput>;

/**
 * The client said yes. The quotation's phases become the project's phases (with the contract value and the budget of each),
 * the contract value is recorded, and the installments the client agreed to are scheduled: percentages of the amount
 * before tax, the last absorbing any cent. A variation adds its phases and amount to the running contract.
 */
export async function acceptQuote(ctx: Ctx, raw: AcceptInput): Promise<ProjectView> {
  const d = check(acceptInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const q = await getQuoteTx(tx, ctx, d.quoteId);
    await assertCanActAt(tx, ctx, catalogue, QUOTE, "accept", q.outlet_id);
    if (q.status !== "sent") throw new UserError("Only a quotation that was sent can be accepted.");
    if (q.valid_until && q.valid_until < new Date().toISOString().slice(0, 10)) throw new UserError(`This quotation expired on ${q.valid_until}. Revise it first.`);
    const p = await getRow<Project>(tx, ctx, catalogue, PROJECT, q.project_id);
    const plan = d.installments.length ? d.installments : [{ label: q.kind === "variation" ? `Variation ${q.number}` : "Advance", pct: "100", trigger: "acceptance" as const, phaseSeq: undefined, dueOn: undefined }];
    const total = (await tx.query("SELECT COALESCE(sum(p::numeric), 0)::text AS s FROM unnest($1::text[]) p", [plan.map((x) => x.pct)])).rows[0].s as string;
    if (Number(total) !== 100) throw new UserError(`The installments add up to ${Number(total)}%. They must add up to 100%.`);
    for (const i of plan) {
      if (i.trigger === "date" && !i.dueOn) throw new UserError(`Choose the due date for "${i.label}".`);
      if (i.trigger === "phase_done" && !i.phaseSeq) throw new UserError(`Choose the phase for "${i.label}".`);
    }
    if (q.kind === "original" && p.accepted_quote_id) throw new UserError("This project already has an accepted quotation.");
    if (q.kind === "variation" && !p.accepted_quote_id) throw new UserError("Accept the original quotation first.");

    await tx.query("UPDATE int_quote SET status = 'accepted', accepted_at = now(), accepted_by = $2 WHERE id = $1", [q.id, ctx.userId]);
    // Other sent versions of the same kind are now moot.
    await tx.query("UPDATE int_quote SET status = 'superseded' WHERE project_id = $1 AND kind = $2 AND status = 'sent' AND id <> $3", [p.id, q.kind, q.id]);

    // Phases: the discount is spread over the phases; the last absorbs rounding.
    const base = (await tx.query("SELECT COALESCE(max(seq), 0) AS n FROM int_phase WHERE project_id = $1", [p.id])).rows[0].n as number;
    const start = d.startOn ?? p.start_on ?? new Date().toISOString().slice(0, 10);
    let cursor = q.kind === "original" ? start : (await tx.query("SELECT COALESCE(max(planned_end), $2::date)::text AS e FROM int_phase WHERE project_id = $1", [p.id, start])).rows[0].e as string;
    let allocated = "0";
    const created: { id: string; seq: number }[] = [];
    for (let i = 0; i < q.phases.length; i++) {
      const f = q.phases[i]!;
      const last = i === q.phases.length - 1;
      const value = last ? await sql(tx, "$1::numeric - $2::numeric", [q.subtotal, allocated]) : await sql(tx, "round($1::numeric * (100 - $2::numeric) / 100, 2)", [f.total, q.discount_pct]);
      allocated = await sql(tx, "$1::numeric + $2::numeric", [allocated, value]);
      const end = f.days ? ((await tx.query("SELECT ($1::date + $2::int)::text AS e", [cursor, f.days])).rows[0].e as string) : null;
      const r = await tx.query(
        "INSERT INTO int_phase (tenant_id, project_id, quote_id, seq, name, planned_days, planned_start, planned_end, contract_value, budget_cost) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id, seq",
        [ctx.tenantId, p.id, q.id, base + i + 1, f.name, f.days, f.days ? cursor : null, end, value, f.cost],
      );
      created.push(r.rows[0]);
      if (end) cursor = end;
    }

    // Installments from the plan.
    const seqBase = (await tx.query("SELECT COALESCE(max(seq), 0) AS n FROM int_installment WHERE project_id = $1", [p.id])).rows[0].n as number;
    let planned = "0";
    for (let i = 0; i < plan.length; i++) {
      const x = plan[i]!;
      const last = i === plan.length - 1;
      const amount = last ? await sql(tx, "$1::numeric - $2::numeric", [q.subtotal, planned]) : await sql(tx, "round($1::numeric * $2::numeric / 100, 2)", [q.subtotal, x.pct]);
      planned = await sql(tx, "$1::numeric + $2::numeric", [planned, amount]);
      if (Number(amount) <= 0) continue;
      let phaseId: string | null = null;
      if (x.trigger === "phase_done") {
        phaseId = created[Number(x.phaseSeq) - 1]?.id ?? null;
        if (!phaseId) throw new UserError(`"${x.label}" points at phase ${x.phaseSeq}, which isn't in this quotation.`);
      }
      await tx.query("INSERT INTO int_installment (tenant_id, project_id, quote_id, seq, label, trigger, phase_id, due_on, amount) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [ctx.tenantId, p.id, q.id, seqBase + i + 1, x.label, x.trigger, phaseId, x.trigger === "date" ? x.dueOn : null, amount]);
    }

    await tx.query(
      `UPDATE int_project SET contract_subtotal = contract_subtotal + $2::numeric, contract_tax = contract_tax + $3::numeric,
              accepted_quote_id = COALESCE(accepted_quote_id, CASE WHEN $4 = 'original' THEN $5::uuid END), status = CASE WHEN status IN ('lead', 'quoted') THEN 'active' ELSE status END,
              start_on = COALESCE(start_on, $6::date) WHERE id = $1`,
      [p.id, q.subtotal, q.tax_total, q.kind, q.id, start],
    );
    await emit(tx, ctx, "interior.quote.accepted", { projectId: p.id, quoteId: q.id, kind: q.kind, subtotal: q.subtotal });
    return projectViewTx(tx, ctx, p.id);
  }).catch(friendly);
}

// ---------------------------------------------------------------- phases

/** Update how far a phase is. 100 finishes it (which can make an installment due); less than 100 reopens a finished one. */
export async function setPhaseProgress(ctx: Ctx, phaseId: string, pct: number | string): Promise<Phase> {
  const n = check(z.coerce.number().int().min(0, "Progress is 0 to 100.").max(100, "Progress is 0 to 100."), pct, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const f = (await tx.query("SELECT f.id, f.project_id, f.status FROM int_phase f WHERE f.id = $1", [phaseId])).rows[0];
    if (!f) throw new UserError("That phase doesn't exist.");
    const p = await getRow<Project>(tx, ctx, catalogue, PROJECT, f.project_id);
    await assertCanActAt(tx, ctx, catalogue, PROJECT, "progress", p.outlet_id);
    if (!["active", "handover"].includes(p.status)) throw new UserError("Only an active project can be updated.");
    const status = n === 100 ? "done" : n === 0 ? "planned" : "in_progress";
    await tx.query("UPDATE int_phase SET progress_pct = $2, status = $3, done_on = CASE WHEN $3 = 'done' THEN COALESCE(done_on, current_date) ELSE NULL END WHERE id = $1", [phaseId, n, status]);
    return (await projectViewTx(tx, ctx, f.project_id)).phases.find((x) => x.id === phaseId)!;
  });
}

// ---------------------------------------------------------------- site costs

const costInput = z.object({
  projectId: uuid("Choose the project."),
  phaseId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  costDate: isoDate,
  kind: z.enum(["material", "labour", "subcontract", "other"]),
  description: z.string().trim().min(1, "Say what the money was for.").max(300),
  amount: decimal({ int: 16, frac: 2, min: "positive", message: "Enter an amount greater than zero (up to 2 decimals)." }),
  partyId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  paidVia: z.enum(["cash", "bank"]).default("cash"),
});
export type CostInput = z.input<typeof costInput>;

const COST_ACCOUNT = { material: "project_materials", labour: "project_labour", subcontract: "project_subcontract", other: "project_other" } as const;

/** Record money spent on site. It is booked at once, carrying the project's tag: Dr the cost account, Cr cash or bank. */
export async function addCost(ctx: Ctx, raw: CostInput): Promise<Cost> {
  const d = check(costInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const p = await getRow<Project>(tx, ctx, catalogue, PROJECT, d.projectId);
    await assertCanActAt(tx, ctx, catalogue, COST, "create", p.outlet_id);
    if (!["active", "handover"].includes(p.status)) throw new UserError("Costs can be recorded on an active project.");
    if (d.phaseId) {
      const f = await tx.query("SELECT 1 FROM int_phase WHERE id = $1 AND project_id = $2", [d.phaseId, p.id]);
      if (!f.rowCount) throw new UserError("That phase isn't part of this project.");
    }
    const s = await settingsTx(tx);
    const expense = s[COST_ACCOUNT[d.kind]];
    const money = d.paidVia === "bank" ? s.bank : s.cash;
    if (!expense || !money) throw new UserError("The site cost, cash or bank accounts aren't set. Check Accounting settings.");
    const journal = (await tx.query("SELECT code FROM journal WHERE kind = $1 AND is_active ORDER BY code LIMIT 1", [d.paidVia])).rows[0];
    if (!journal) throw new UserError(`There is no ${d.paidVia} journal.`);
    const dim = (await tx.query("SELECT dimension_id FROM analytic_value WHERE id = $1", [p.tag_value_id])).rows[0].dimension_id as string;
    let move: { id: string };
    try {
      move = await postSystemEntryTx(tx, ctx, {
        journalCode: journal.code, outletId: p.outlet_id, date: d.costDate, ref: `${p.number} ${d.kind}`, narration: d.description, sourceType: "int_cost",
        lines: [{ accountId: expense, debit: d.amount, description: d.description, tags: { [dim]: p.tag_value_id } }, { accountId: money, credit: d.amount, description: d.description, tags: { [dim]: p.tag_value_id } }],
      });
    } catch (err) {
      mapLedgerError(err);
    }
    const c = await insertRow<{ id: string }>(tx, ctx, catalogue, COST, { project_id: p.id, phase_id: d.phaseId ?? null, outlet_id: p.outlet_id, cost_date: d.costDate, kind: d.kind, description: d.description, amount: d.amount, party_id: d.partyId ?? null, paid_via: d.paidVia, move_id: move.id, created_by: ctx.userId });
    return (await projectViewTx(tx, ctx, p.id)).costs.find((x) => x.id === c.id)!;
  });
}

/** Undo a cost that was entered by mistake: the books get a reversing entry and the cost drops out of the project. */
export async function reverseCost(ctx: Ctx, costId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const c = await getRow<{ id: string; outlet_id: string; move_id: string; reversed_at: string | null }>(tx, ctx, catalogue, COST, costId);
    await assertCanActAt(tx, ctx, catalogue, COST, "reverse", c.outlet_id);
    if (c.reversed_at) throw new UserError("That cost was already reversed.");
    let rev: { id: string };
    try {
      rev = await reverseSystemEntryTx(tx, ctx, c.move_id, new Date().toISOString().slice(0, 10));
    } catch (err) {
      mapLedgerError(err);
    }
    await tx.query("UPDATE int_cost SET reversed_at = now(), reversal_move_id = $2 WHERE id = $1", [costId, rev.id]);
  });
}

// ---------------------------------------------------------------- reports

export interface ProjectFinancials {
  project_id: string; number: string; name: string; client_name: string; status: ProjectStatus;
  contract: string; budget: string; spent: string; invoiced: string; margin_now: string; forecast_margin: string; progress_pct: number;
}

/**
 * Where every project stands: the contract value, what we budgeted, what has actually been spent and invoiced (from the ledger,
 * by the project's tag, so supplier bills and stock issued to the project count too), and the margin if it ends on budget.
 */
export async function portfolio(ctx: Ctx): Promise<ProjectFinancials[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PROJECT, "read");
    await assertCan(tx, ctx, catalogue, "accounting.line", "read");
    const proj = await scopedWhere(tx, ctx, catalogue, PROJECT, "read");
    const lines = await scopedWhere(tx, ctx, catalogue, "accounting.line", "read", proj.params.length + 1);
    const r = await tx.query(
      `WITH pl AS (
         SELECT l.id, l.account_id, l.debit, l.credit FROM (SELECT * FROM move_line WHERE ${lines.sql}) l JOIN move m ON m.id = l.move_id AND m.status = 'posted'
       )
       SELECT p.id AS project_id, p.number, p.name, c.name AS client_name, p.status,
              (p.contract_subtotal)::numeric(20, 2)::text AS contract,
              COALESCE((SELECT sum(budget_cost) FROM int_phase f WHERE f.project_id = p.id), 0)::numeric(20, 2)::text AS budget,
              COALESCE(sum((pl.debit - pl.credit) * t.share / 100) FILTER (WHERE a.type = 'expense'), 0)::numeric(20, 2)::text AS spent,
              COALESCE(sum((pl.credit - pl.debit) * t.share / 100) FILTER (WHERE a.type = 'income'), 0)::numeric(20, 2)::text AS invoiced,
              (COALESCE(sum((pl.credit - pl.debit) * t.share / 100) FILTER (WHERE a.type = 'income'), 0) - COALESCE(sum((pl.debit - pl.credit) * t.share / 100) FILTER (WHERE a.type = 'expense'), 0))::numeric(20, 2)::text AS margin_now,
              (p.contract_subtotal - GREATEST(COALESCE((SELECT sum(budget_cost) FROM int_phase f WHERE f.project_id = p.id), 0), COALESCE(sum((pl.debit - pl.credit) * t.share / 100) FILTER (WHERE a.type = 'expense'), 0)))::numeric(20, 2)::text AS forecast_margin,
              COALESCE((SELECT round(sum(f.progress_pct * f.contract_value) / NULLIF(sum(f.contract_value), 0)) FROM int_phase f WHERE f.project_id = p.id), 0)::int AS progress_pct
         FROM (SELECT * FROM int_project WHERE ${proj.sql}) p JOIN party c ON c.id = p.client_id
         LEFT JOIN move_line_tag t ON t.value_id = p.tag_value_id LEFT JOIN pl ON pl.id = t.line_id LEFT JOIN account a ON a.id = pl.account_id AND a.type IN ('income', 'expense')
        GROUP BY p.id, p.number, p.name, p.status, p.contract_subtotal, p.created_at, c.name ORDER BY p.created_at DESC`,
      [...proj.params, ...lines.params],
    );
    return r.rows;
  });
}

export interface PipelineRow { status: string; kind: string; quotes: number; subtotal: string }

/** Quotations by stage, and what share of the value sent was accepted. */
export async function quotePipeline(ctx: Ctx): Promise<{ rows: PipelineRow[]; sent_value: string; accepted_value: string; win_rate: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, QUOTE, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, QUOTE, "read");
    const r = await tx.query(`SELECT status, kind, count(*)::int AS quotes, COALESCE(sum(subtotal), 0)::numeric(20, 2)::text AS subtotal FROM (SELECT * FROM int_quote WHERE ${scope.sql}) q GROUP BY status, kind ORDER BY kind, status`, scope.params);
    const v = (await tx.query(`SELECT COALESCE(sum(subtotal) FILTER (WHERE status IN ('sent', 'accepted', 'rejected', 'superseded') AND sent_at IS NOT NULL), 0)::numeric(20, 2)::text AS sent, COALESCE(sum(subtotal) FILTER (WHERE status = 'accepted'), 0)::numeric(20, 2)::text AS accepted FROM (SELECT * FROM int_quote WHERE ${scope.sql}) q WHERE kind = 'original'`, scope.params)).rows[0];
    const win = Number(v.sent) > 0 ? await sql(tx, "round($1::numeric / $2::numeric * 100, 1)", [v.accepted, v.sent]) : "0";
    return { rows: r.rows, sent_value: v.sent, accepted_value: v.accepted, win_rate: win };
  });
}

export async function dueInstallments(ctx: Ctx): Promise<(Installment & { project_number: string; project_name: string; client_name: string })[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PROJECT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, PROJECT, "read");
    const r = await tx.query(
      `SELECT i.id, i.project_id, i.quote_id, i.seq, i.label, i.trigger, i.phase_id, f.name AS phase_name, i.due_on::text AS due_on, i.amount::text AS amount, i.status, i.invoice_id, true AS due,
              p.number AS project_number, p.name AS project_name, c.name AS client_name
         FROM (SELECT * FROM int_project WHERE ${scope.sql}) p JOIN int_installment i ON i.project_id = p.id JOIN party c ON c.id = p.client_id LEFT JOIN int_phase f ON f.id = i.phase_id
        WHERE i.status = 'planned' AND (i.trigger = 'acceptance' OR (i.trigger = 'phase_done' AND f.status = 'done') OR (i.trigger = 'date' AND i.due_on <= current_date) OR (i.trigger = 'handover' AND p.status IN ('handover', 'closed')))
        ORDER BY p.number, i.seq`,
      scope.params,
    );
    return r.rows;
  });
}
