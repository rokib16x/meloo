import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, isoDate, uuid } from "@/platform/data/validate";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertRowAccess, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { createParty } from "../contacts/service";
import { pickTeamOwnerTx, scoreLeadTx } from "./depth";

const LEAD = "crm.lead";
const STAGE = "crm.stage";
const REASON = "crm.lost_reason";
const TAG = "crm.tag";
const TEAM = "crm.team";

export interface Stage { id: string; name: string; seq: number; probability: string; color: string | null }
export interface LostReason { id: string; name: string; is_active: boolean }
export interface Tag { id: string; name: string }
export interface Team { id: string; name: string; leader_id: string | null; is_active: boolean }
export type LeadState = "open" | "won" | "lost";
export interface Lead {
  id: string;
  number: string;
  name: string;
  kind: "lead" | "opportunity";
  stage_id: string | null;
  contact_id: string | null;
  contact_name: string | null;
  company_name: string | null;
  email: string | null;
  phone: string | null;
  expected_revenue: string;
  probability: string;
  priority: number;
  owner_id: string | null;
  team_id: string | null;
  expected_close: string | null;
  state: LeadState;
  lost_reason_id: string | null;
  closed_at: string | null;
  source: string | null;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  score: number;
}
export interface LeadRow extends Lead {
  stage_name: string | null;
  owner_name: string | null;
  team_name: string | null;
  contact_display: string | null;
  lost_reason: string | null;
  weighted: string;
  tags: string[];
}

const text = (max: number) => z.string().trim().max(max).transform((v) => (v === "" ? null : v)).nullable().optional();
const money = decimal({ int: 16, frac: 2, message: "Enter an amount like 1500.00 (up to 2 decimals, not negative)." });
const pct = z.union([z.string(), z.number()]).transform((v) => String(v).trim()).refine((v) => /^\d{1,3}(\.\d{1,2})?$/.test(v) && Number(v) <= 100, "Enter a probability between 0 and 100.");
const optId = z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional();
const optDate = z.union([isoDate, z.literal(""), z.null()]).transform((v) => v || null).optional();

export const leadInput = z.object({
  name: z.string().trim().min(1, "Give the lead a name, like the company or the deal.").max(200),
  kind: z.enum(["lead", "opportunity"]).optional(),
  stageId: optId,
  contactId: optId,
  contactName: text(120),
  companyName: text(160),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email address."), z.null()]).transform((v) => v || null).optional(),
  phone: text(40),
  expectedRevenue: money.optional(),
  probability: pct.optional(),
  priority: z.number().int().min(0).max(3).optional(),
  ownerId: optId,
  teamId: optId,
  expectedClose: optDate,
  source: text(80),
  notes: text(4000),
  tagIds: z.array(uuid()).max(20).optional(),
});
export type LeadInput = z.input<typeof leadInput>;

const friendly = (err: unknown): never => {
  const u = uniqueViolation(err);
  if (u !== null) throw new UserError("That name is already used.");
  if (pgCode(err) === "23503") throw new UserError("That is still used by leads. Archive or change them first.");
  throw err;
};

// ---------------------------------------------------------------- setup: stages, reasons, tags, teams

export const listStages = (ctx: Ctx) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, STAGE, "read");
    return (await tx.query("SELECT id, name, seq, probability::text, color FROM crm_stage ORDER BY seq, name")).rows as Stage[];
  });

export async function saveStage(ctx: Ctx, input: { id?: string; name: string; seq?: number; probability?: string | number; color?: string | null }): Promise<Stage> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a stage name.").max(80), seq: z.number().int().min(0).max(10000).optional(), probability: pct.optional(), color: z.preprocess((v) => (v === "" ? null : v), z.enum(["primary", "info", "ok", "warn", "bad", "accent", "neutral"]).nullable()).optional() }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const vals = { name: d.name, ...(d.seq !== undefined ? { seq: d.seq } : {}), ...(d.probability !== undefined ? { probability: d.probability } : {}), ...(d.color !== undefined ? { color: d.color } : {}) };
    if (d.id) await updateRow(tx, ctx, catalogue, STAGE, d.id, vals);
    else {
      const next = (await tx.query("SELECT COALESCE(max(seq), 0) + 10 AS n FROM crm_stage")).rows[0].n;
      d.id = ((await insertRow<{ id: string }>(tx, ctx, catalogue, STAGE, { seq: next, ...vals })) as { id: string }).id;
    }
    return (await tx.query("SELECT id, name, seq, probability::text, color FROM crm_stage WHERE id = $1", [d.id])).rows[0] as Stage;
  }).catch(friendly);
}

export async function deleteStage(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const used = await tx.query("SELECT 1 FROM crm_lead WHERE stage_id = $1 LIMIT 1", [id]);
    if (used.rowCount) throw new UserError("Leads are still in this stage. Move them to another stage first.");
    await deleteRow(tx, ctx, catalogue, STAGE, id);
  }).catch(friendly);
}

export const listLostReasons = (ctx: Ctx) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, REASON, "read");
    return (await tx.query("SELECT id, name, is_active FROM crm_lost_reason ORDER BY name")).rows as LostReason[];
  });
export async function saveLostReason(ctx: Ctx, input: { id?: string; name: string; isActive?: boolean }): Promise<LostReason> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a reason.").max(120), isActive: z.boolean().optional() }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const vals = { name: d.name, ...(d.isActive !== undefined ? { is_active: d.isActive } : {}) };
    return d.id ? await updateRow<LostReason>(tx, ctx, catalogue, REASON, d.id, vals) : await insertRow<LostReason>(tx, ctx, catalogue, REASON, vals);
  }).catch(friendly);
}
export const deleteLostReason = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, REASON, id)).catch(friendly);

export const listTags = (ctx: Ctx) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TAG, "read");
    return (await tx.query("SELECT id, name FROM crm_tag ORDER BY name")).rows as Tag[];
  });
export async function createTag(ctx: Ctx, name: string): Promise<Tag> {
  const n = check(z.string().trim().min(1, "Enter a tag name.").max(60), name, UserError);
  return withTenant(ctx.tenantId, (tx) => insertRow<Tag>(tx, ctx, catalogue, TAG, { name: n })).catch(friendly);
}
export const deleteTag = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, TAG, id)).catch(friendly);

export const listTeams = (ctx: Ctx) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TEAM, "read");
    return (await tx.query("SELECT id, name, leader_id, is_active FROM crm_team ORDER BY name")).rows as Team[];
  });
export async function saveTeam(ctx: Ctx, input: { id?: string; name: string; leaderId?: string | null; isActive?: boolean }): Promise<Team> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a team name.").max(80), leaderId: optId, isActive: z.boolean().optional() }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const vals = { name: d.name, ...(d.leaderId !== undefined ? { leader_id: d.leaderId } : {}), ...(d.isActive !== undefined ? { is_active: d.isActive } : {}) };
    return d.id ? await updateRow<Team>(tx, ctx, catalogue, TEAM, d.id, vals) : await insertRow<Team>(tx, ctx, catalogue, TEAM, vals);
  }).catch(friendly);
}
export const deleteTeam = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, TEAM, id)).catch(friendly);

// ---------------------------------------------------------------- leads

async function firstStage(tx: Tx): Promise<Stage> {
  const s = (await tx.query("SELECT id, name, seq, probability::text, color FROM crm_stage ORDER BY seq, name LIMIT 1")).rows[0] as Stage | undefined;
  if (!s) throw new UserError("Add a pipeline stage first (CRM → Setup).");
  return s;
}
async function stageById(tx: Tx, id: string): Promise<Stage> {
  const s = (await tx.query("SELECT id, name, seq, probability::text, color FROM crm_stage WHERE id = $1", [id])).rows[0] as Stage | undefined;
  if (!s) throw new UserError("That stage doesn't exist.");
  return s;
}

function columns(d: z.output<typeof leadInput>): Record<string, unknown> {
  const c: Record<string, unknown> = {};
  const set = (col: string, v: unknown) => { if (v !== undefined) c[col] = v; };
  set("name", d.name); set("contact_id", d.contactId); set("contact_name", d.contactName); set("company_name", d.companyName); set("email", d.email); set("phone", d.phone);
  set("expected_revenue", d.expectedRevenue); set("probability", d.probability); set("priority", d.priority); set("owner_id", d.ownerId); set("team_id", d.teamId);
  set("expected_close", d.expectedClose); set("source", d.source); set("notes", d.notes);
  return c;
}

async function setTags(tx: Tx, ctx: Ctx, leadId: string, tagIds: string[]): Promise<void> {
  await tx.query("DELETE FROM crm_lead_tag WHERE lead_id = $1", [leadId]);
  for (const t of new Set(tagIds)) await tx.query("INSERT INTO crm_lead_tag (tenant_id, lead_id, tag_id) VALUES ($1,$2,$3)", [ctx.tenantId, leadId, t]);
}

/** Add a lead (an enquiry) or, with `kind: "opportunity"`, a deal that starts in the first stage. */
export async function createLead(ctx: Ctx, raw: LeadInput): Promise<Lead> {
  const d = check(leadInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const kind = d.kind ?? "lead";
    const vals = columns(d);
    if (kind === "opportunity") {
      const stage = d.stageId ? await stageById(tx, d.stageId) : await firstStage(tx);
      vals.stage_id = stage.id;
      if (d.probability === undefined) vals.probability = stage.probability;
    } else if (d.stageId) vals.stage_id = null;
    // A lead with no salesperson, on a team that hands leads out, goes to the member with the fewest open deals.
    if ((vals.owner_id === undefined || vals.owner_id === null) && d.teamId) {
      const picked = await pickTeamOwnerTx(tx, d.teamId);
      if (picked) vals.owner_id = picked;
    }
    const lead = await insertRow<Lead>(tx, ctx, catalogue, LEAD, { owner_id: ctx.userId, ...vals, kind, number: await nextNumber(tx, ctx.tenantId, "crm.lead", "L"), created_by: ctx.userId });
    if (d.tagIds) await setTags(tx, ctx, lead.id, d.tagIds);
    await scoreLeadTx(tx, lead.id);
    return { ...lead, score: (await tx.query("SELECT score FROM crm_lead WHERE id = $1", [lead.id])).rows[0].score } as Lead;
  }).catch(friendly);
}

/** Change some fields. Only what is sent changes. A closed lead cannot be edited until it is restored. */
export async function updateLead(ctx: Ctx, id: string, raw: Partial<LeadInput>): Promise<Lead> {
  const d = check(leadInput.partial(), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Lead>(tx, ctx, catalogue, LEAD, id);
    if (cur.state !== "open") throw new UserError("This deal is closed. Restore it to change it.");
    const vals = columns(d as z.output<typeof leadInput>);
    if (d.stageId !== undefined && d.stageId !== null) {
      if (cur.kind !== "opportunity") throw new UserError("Convert the lead to an opportunity before giving it a stage.");
      const stage = await stageById(tx, d.stageId);
      vals.stage_id = stage.id;
      if (d.probability === undefined && stage.id !== cur.stage_id) vals.probability = stage.probability;
    }
    const lead = Object.keys(vals).length ? await updateRow<Lead>(tx, ctx, catalogue, LEAD, id, vals) : cur;
    if (d.tagIds) await setTags(tx, ctx, id, d.tagIds);
    await scoreLeadTx(tx, id);
    return { ...lead, score: (await tx.query("SELECT score FROM crm_lead WHERE id = $1", [id])).rows[0].score } as Lead;
  }).catch(friendly);
}

export async function deleteLead(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, LEAD, id)).catch(friendly);
}

/** The lead is qualified: it becomes an opportunity in the first stage. With `createContact` a contact is made from the lead's details. */
export async function convertLead(ctx: Ctx, id: string, opts: { createContact?: boolean } = {}): Promise<Lead> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Lead>(tx, ctx, catalogue, LEAD, id);
    if (cur.kind === "opportunity") throw new UserError("This is already an opportunity.");
    if (cur.state !== "open") throw new UserError("This lead is closed. Restore it first.");
    const stage = await firstStage(tx);
    const vals: Record<string, unknown> = { kind: "opportunity", stage_id: stage.id, probability: stage.probability };
    if (opts.createContact && !cur.contact_id) {
      const nm = cur.company_name || cur.contact_name || cur.name;
      const party = await createParty(ctx, { name: nm, kind: cur.company_name ? "company" : "person", email: cur.email ?? "", phone: cur.phone ?? "", isCustomer: true });
      vals.contact_id = party.id;
    }
    return updateRow<Lead>(tx, ctx, catalogue, LEAD, id, vals);
  }).catch(friendly);
}

export async function moveStage(ctx: Ctx, id: string, stageId: string): Promise<Lead> {
  return updateLead(ctx, id, { stageId });
}

export async function winLead(ctx: Ctx, id: string): Promise<Lead> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertRowAccess(tx, ctx, catalogue, LEAD, "write", id);
    const cur = await getRow<Lead>(tx, ctx, catalogue, LEAD, id);
    if (cur.kind !== "opportunity") throw new UserError("Only opportunities can be won. Convert the lead first.");
    if (cur.state !== "open") throw new UserError("This deal is already closed.");
    await tx.query("UPDATE crm_lead SET state = 'won', probability = 100, closed_at = now(), updated_at = now() WHERE id = $1", [id]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'crm.lead.win',$3,$4)", [ctx.tenantId, ctx.userId, LEAD, id]);
    return getRow<Lead>(tx, ctx, catalogue, LEAD, id);
  });
}

export async function loseLead(ctx: Ctx, id: string, reasonId?: string): Promise<Lead> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertRowAccess(tx, ctx, catalogue, LEAD, "write", id);
    const cur = await getRow<Lead>(tx, ctx, catalogue, LEAD, id);
    if (cur.state !== "open") throw new UserError("This deal is already closed.");
    if (reasonId) {
      const ok = await tx.query("SELECT 1 FROM crm_lost_reason WHERE id = $1", [reasonId]);
      if (!ok.rowCount) throw new UserError("That reason doesn't exist.");
    }
    await tx.query("UPDATE crm_lead SET state = 'lost', probability = 0, lost_reason_id = $2, closed_at = now(), updated_at = now() WHERE id = $1", [id, reasonId ?? null]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'crm.lead.lose',$3,$4,$5)", [ctx.tenantId, ctx.userId, LEAD, id, JSON.stringify({ reasonId: reasonId ?? null })]);
    return getRow<Lead>(tx, ctx, catalogue, LEAD, id);
  });
}

export async function restoreLead(ctx: Ctx, id: string): Promise<Lead> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertRowAccess(tx, ctx, catalogue, LEAD, "write", id);
    const cur = await getRow<Lead>(tx, ctx, catalogue, LEAD, id);
    if (cur.state === "open") throw new UserError("This deal is still open.");
    const stage = cur.stage_id ? await stageById(tx, cur.stage_id) : null;
    await tx.query("UPDATE crm_lead SET state = 'open', closed_at = NULL, lost_reason_id = NULL, probability = $2, updated_at = now() WHERE id = $1", [id, stage ? stage.probability : "10"]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'crm.lead.restore',$3,$4)", [ctx.tenantId, ctx.userId, LEAD, id]);
    return getRow<Lead>(tx, ctx, catalogue, LEAD, id);
  });
}

// ---------------------------------------------------------------- reading

export interface LeadFilter {
  q?: string;
  kind?: "lead" | "opportunity";
  states?: LeadState[];
  stageIds?: string[];
  ownerId?: string;
  teamId?: string;
  tagId?: string;
  priority?: number;
  mine?: boolean;
  unassigned?: boolean;
  closeBefore?: string;
  sort?: "recent" | "revenue" | "close" | "score";
  page?: number;
  pageSize?: number;
}

const SELECT = `SELECT l.id, l.number, l.name, l.kind, l.stage_id, l.contact_id, l.contact_name, l.company_name, l.email, l.phone,
       l.expected_revenue::text, l.probability::text, l.priority, l.owner_id, l.team_id, l.expected_close::text, l.state, l.lost_reason_id,
       l.closed_at::text, l.source, l.notes, l.created_by, l.created_at::text, l.updated_at::text, l.score,
       s.name AS stage_name, u.name AS owner_name, t.name AS team_name, COALESCE(p.name, l.company_name, l.contact_name) AS contact_display, r.name AS lost_reason,
       round(l.expected_revenue * l.probability / 100, 2)::text AS weighted,
       COALESCE((SELECT array_agg(tg.name ORDER BY tg.name) FROM crm_lead_tag lt JOIN crm_tag tg ON tg.id = lt.tag_id WHERE lt.lead_id = l.id), '{}') AS tags`;
const JOINS = `LEFT JOIN crm_stage s ON s.id = l.stage_id LEFT JOIN app_user u ON u.id = l.owner_id LEFT JOIN crm_team t ON t.id = l.team_id
       LEFT JOIN party p ON p.id = l.contact_id LEFT JOIN crm_lost_reason r ON r.id = l.lost_reason_id`;

function where(f: LeadFilter, ctx: Ctx, scopeSql: string, params: unknown[]): string {
  const w = [scopeSql];
  if (f.kind) w.push(`l.kind = $${params.push(f.kind)}`);
  if (f.states?.length) w.push(`l.state = ANY($${params.push(f.states)}::text[])`);
  if (f.stageIds?.length) w.push(`l.stage_id = ANY($${params.push(f.stageIds)}::uuid[])`);
  if (f.ownerId) w.push(`l.owner_id = $${params.push(f.ownerId)}`);
  if (f.mine) w.push(`l.owner_id = $${params.push(ctx.userId)}`);
  if (f.unassigned) w.push("l.owner_id IS NULL");
  if (f.teamId) w.push(`l.team_id = $${params.push(f.teamId)}`);
  if (f.tagId) w.push(`EXISTS (SELECT 1 FROM crm_lead_tag lt WHERE lt.lead_id = l.id AND lt.tag_id = $${params.push(f.tagId)})`);
  if (f.priority !== undefined) w.push(`l.priority >= $${params.push(f.priority)}`);
  if (f.closeBefore) w.push(`l.expected_close <= $${params.push(f.closeBefore)}::date`);
  if (f.q?.trim()) {
    const p = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
    w.push(`(l.name ILIKE ${p} OR l.number ILIKE ${p} OR l.contact_name ILIKE ${p} OR l.company_name ILIKE ${p} OR l.email ILIKE ${p} OR p.name ILIKE ${p})`);
  }
  return w.join(" AND ");
}

export async function listLeads(ctx: Ctx, f: LeadFilter = {}): Promise<{ rows: LeadRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LEAD, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, LEAD, "read");
    const params: unknown[] = [...scope.params];
    const w = where(f, ctx, "TRUE", params);
    const size = Math.min(f.pageSize ?? 25, 200);
    const order = f.sort === "score" ? "l.score DESC, l.created_at DESC" : f.sort === "revenue" ? "l.expected_revenue DESC" : f.sort === "close" ? "l.expected_close ASC NULLS LAST" : "l.created_at DESC";
    const src = `(SELECT * FROM crm_lead WHERE ${scope.sql}) l ${JOINS}`;
    const rows = await tx.query(`${SELECT} FROM ${src} WHERE ${w} ORDER BY ${order}, l.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`, params);
    const total = await tx.query(`SELECT count(*)::int AS n FROM ${src} WHERE ${w}`, params);
    return { rows: rows.rows as LeadRow[], total: total.rows[0].n };
  });
}

export async function getLead(ctx: Ctx, id: string): Promise<LeadRow> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow(tx, ctx, catalogue, LEAD, id);
    const r = await tx.query(`${SELECT} FROM crm_lead l ${JOINS} WHERE l.id = $1`, [id]);
    return r.rows[0] as LeadRow;
  });
}

export interface BoardColumn { stage: Stage; count: number; revenue: string; weighted: string; leads: LeadRow[] }

/** The pipeline: one column per stage with how many deals, their expected revenue and the probability-weighted forecast, summed in the database. */
export async function pipelineBoard(ctx: Ctx, f: LeadFilter = {}): Promise<BoardColumn[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LEAD, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, LEAD, "read");
    const params: unknown[] = [...scope.params];
    const w = where({ ...f, kind: "opportunity", states: ["open"] }, ctx, "TRUE", params);
    const src = `(SELECT * FROM crm_lead WHERE ${scope.sql}) l ${JOINS}`;
    const stages = (await tx.query("SELECT id, name, seq, probability::text, color FROM crm_stage ORDER BY seq, name")).rows as Stage[];
    const sums = await tx.query(`SELECT l.stage_id, count(*)::int AS n, COALESCE(sum(l.expected_revenue), 0)::numeric(20,2)::text AS revenue, COALESCE(sum(round(l.expected_revenue * l.probability / 100, 2)), 0)::numeric(20,2)::text AS weighted FROM ${src} WHERE ${w} GROUP BY l.stage_id`, params);
    const cards = await tx.query(`${SELECT} FROM ${src} WHERE ${w} ORDER BY l.priority DESC, l.expected_revenue DESC, l.id LIMIT 500`, params);
    return stages.map((stage) => {
      const s = sums.rows.find((x) => x.stage_id === stage.id);
      return { stage, count: s?.n ?? 0, revenue: s?.revenue ?? "0.00", weighted: s?.weighted ?? "0.00", leads: (cards.rows as LeadRow[]).filter((c) => c.stage_id === stage.id) };
    });
  });
}

export type LeadGroup = "stage" | "owner" | "team" | "month" | "source" | "state" | "kind";
export interface LeadSummaryRow { key: string; label: string; count: number; revenue: string; weighted: string }

export async function leadSummary(ctx: Ctx, group: LeadGroup, f: LeadFilter = {}): Promise<LeadSummaryRow[]> {
  const expr = { stage: "COALESCE(s.name, '-')", owner: "COALESCE(u.name, '-')", team: "COALESCE(t.name, '-')", month: "COALESCE(to_char(l.expected_close, 'YYYY-MM'), '-')", source: "COALESCE(l.source, '-')", state: "l.state", kind: "l.kind" }[group];
  if (!expr) throw new UserError("Cannot group by that.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LEAD, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, LEAD, "read");
    const params: unknown[] = [...scope.params];
    const w = where(f, ctx, "TRUE", params);
    const src = `(SELECT * FROM crm_lead WHERE ${scope.sql}) l ${JOINS}`;
    const r = await tx.query(
      `SELECT ${expr} AS key, count(*)::int AS count, COALESCE(sum(l.expected_revenue), 0)::numeric(20,2)::text AS revenue, COALESCE(sum(round(l.expected_revenue * l.probability / 100, 2)), 0)::numeric(20,2)::text AS weighted
         FROM ${src} WHERE ${w} GROUP BY 1 ORDER BY ${group === "month" ? "1" : "sum(l.expected_revenue) DESC"} LIMIT 60`,
      params,
    );
    return r.rows.map((x) => ({ key: x.key, label: x.key, count: x.count, revenue: x.revenue, weighted: x.weighted }));
  });
}

export interface CrmStats { openDeals: number; openRevenue: string; forecast: string; newLeads: number; wonThisMonth: number; wonRevenueThisMonth: string; lostThisMonth: number; winRate: string | null; mineOpen: number }

export async function crmStats(ctx: Ctx): Promise<CrmStats> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LEAD, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, LEAD, "read", 2);
    const r = await tx.query(
      `SELECT count(*) FILTER (WHERE kind = 'opportunity' AND state = 'open')::int AS open_deals,
              COALESCE(sum(expected_revenue) FILTER (WHERE kind = 'opportunity' AND state = 'open'), 0)::numeric(20,2)::text AS open_revenue,
              COALESCE(sum(round(expected_revenue * probability / 100, 2)) FILTER (WHERE kind = 'opportunity' AND state = 'open'), 0)::numeric(20,2)::text AS forecast,
              count(*) FILTER (WHERE kind = 'lead' AND state = 'open')::int AS new_leads,
              count(*) FILTER (WHERE state = 'won' AND closed_at >= date_trunc('month', now()))::int AS won_n,
              COALESCE(sum(expected_revenue) FILTER (WHERE state = 'won' AND closed_at >= date_trunc('month', now())), 0)::numeric(20,2)::text AS won_revenue,
              count(*) FILTER (WHERE state = 'lost' AND closed_at >= date_trunc('month', now()))::int AS lost_n,
              count(*) FILTER (WHERE state = 'won')::int AS won_all, count(*) FILTER (WHERE state = 'lost')::int AS lost_all,
              count(*) FILTER (WHERE state = 'open' AND owner_id = $1)::int AS mine_open
         FROM (SELECT * FROM crm_lead WHERE ${scope.sql}) l`,
      [ctx.userId, ...scope.params],
    );
    const x = r.rows[0];
    const closed = x.won_all + x.lost_all;
    const rate = closed > 0 ? (await tx.query("SELECT round($1::numeric * 100 / $2::numeric, 1)::text AS r", [x.won_all, closed])).rows[0].r : null;
    return { openDeals: x.open_deals, openRevenue: x.open_revenue, forecast: x.forecast, newLeads: x.new_leads, wonThisMonth: x.won_n, wonRevenueThisMonth: x.won_revenue, lostThisMonth: x.lost_n, winRate: rate, mineOpen: x.mine_open };
  });
}

/** People who can own a lead: active users, by name. Needs permission to read leads. */
export async function listOwners(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LEAD, "read");
    return (await tx.query("SELECT id, name FROM app_user WHERE is_active ORDER BY name")).rows;
  });
}
