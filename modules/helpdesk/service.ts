import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, uuid } from "@/platform/data/validate";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { addNote } from "@/platform/records/chatter";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { requestRatingTx } from "./ratings";
import { addWorkingHoursTx } from "./hours";

const TICKET = "helpdesk.ticket";
const TEAM = "helpdesk.team";
const STAGE = "helpdesk.stage";
const SLA = "helpdesk.sla";

export interface Stage { id: string; name: string; seq: number; is_closing: boolean; color: string | null }
export interface Team { id: string; name: string; assignment: "manual" | "balanced"; is_active: boolean }
export interface Sla { id: string; name: string; team_id: string | null; min_priority: number; kind: "first_response" | "resolution"; target_hours: string; is_active: boolean }
export interface Ticket {
  id: string; number: string; subject: string; description: string | null; team_id: string; stage_id: string; priority: number; customer_id: string | null; customer_email: string | null; assignee_id: string | null;
  channel: "manual" | "email" | "portal" | "phone"; first_response_at: string | null; closed_at: string | null; first_response_due: string | null; resolution_due: string | null; created_by: string; created_at: string; updated_at: string;
}
export type SlaStatus = "none" | "ok" | "at_risk" | "failed" | "met" | "missed";
export interface TicketRow extends Ticket { team_name: string; stage_name: string; assignee_name: string | null; customer_name: string | null; is_closed: boolean; response_status: SlaStatus; resolution_status: SlaStatus }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("That name is already used.");
  if (pgCode(err) === "23503") throw new UserError("That is still used by tickets. Switch it off or move the tickets first.");
  throw err;
};
const text = (max: number) => z.string().trim().max(max).transform((v) => (v === "" ? null : v)).nullable().optional();
const optId = z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional();

// ---------------------------------------------------------------- setup

export const listStages = (ctx: Ctx) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, STAGE, "read");
    return (await tx.query("SELECT id, name, seq, is_closing, color FROM helpdesk_stage ORDER BY seq, name")).rows as Stage[];
  });
export async function saveStage(ctx: Ctx, input: { id?: string; name: string; seq?: number; isClosing?: boolean; color?: string | null }): Promise<Stage> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a stage name.").max(60), seq: z.number().int().min(0).max(10000).optional(), isClosing: z.boolean().optional(), color: z.preprocess((v) => (v === "" ? null : v), z.enum(["primary", "info", "ok", "warn", "bad", "accent", "neutral"]).nullable()).optional() }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const vals: Record<string, unknown> = { name: d.name };
    if (d.seq !== undefined) vals.seq = d.seq;
    if (d.isClosing !== undefined) vals.is_closing = d.isClosing;
    if (d.color !== undefined) vals.color = d.color;
    if (d.id) return updateRow<Stage>(tx, ctx, catalogue, STAGE, d.id, vals);
    const next = (await tx.query("SELECT COALESCE(max(seq), 0) + 10 AS n FROM helpdesk_stage")).rows[0].n;
    return insertRow<Stage>(tx, ctx, catalogue, STAGE, { seq: next, ...vals });
  }).catch(friendly);
}
export const deleteStage = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, STAGE, id)).catch(friendly);

export interface TeamRow extends Team { members: { id: string; name: string }[] }
export const listTeams = (ctx: Ctx, includeInactive = false) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TEAM, "read");
    return (await tx.query(
      `SELECT t.id, t.name, t.assignment, t.is_active, COALESCE((SELECT json_agg(json_build_object('id', u.id, 'name', u.name) ORDER BY u.name) FROM helpdesk_team_member m JOIN app_user u ON u.id = m.user_id WHERE m.team_id = t.id), '[]'::json) AS members
         FROM helpdesk_team t WHERE ($1::boolean OR t.is_active) ORDER BY t.name`, [includeInactive])).rows as TeamRow[];
  });
export async function saveTeam(ctx: Ctx, input: { id?: string; name: string; assignment?: "manual" | "balanced"; isActive?: boolean; memberIds?: string[] }): Promise<Team> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a team name.").max(60), assignment: z.enum(["manual", "balanced"]).optional(), isActive: z.boolean().optional(), memberIds: z.array(uuid()).max(100).optional() }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const vals: Record<string, unknown> = { name: d.name };
    if (d.assignment) vals.assignment = d.assignment;
    if (d.isActive !== undefined) vals.is_active = d.isActive;
    const team = d.id ? await updateRow<Team>(tx, ctx, catalogue, TEAM, d.id, vals) : await insertRow<Team>(tx, ctx, catalogue, TEAM, vals);
    if (d.memberIds) {
      await tx.query("DELETE FROM helpdesk_team_member WHERE team_id = $1", [team.id]);
      for (const u of new Set(d.memberIds)) await tx.query("INSERT INTO helpdesk_team_member (tenant_id, team_id, user_id) VALUES ($1,$2,$3)", [ctx.tenantId, team.id, u]);
    }
    return team;
  }).catch(friendly);
}
export const deleteTeam = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, TEAM, id)).catch(friendly);

export const listSlas = (ctx: Ctx) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SLA, "read");
    return (await tx.query("SELECT id, name, team_id, min_priority, kind, target_hours::text, is_active FROM helpdesk_sla ORDER BY kind, min_priority, name")).rows as Sla[];
  });
export async function saveSla(ctx: Ctx, input: { id?: string; name: string; teamId?: string | null; minPriority?: number; kind: "first_response" | "resolution"; targetHours: string | number; isActive?: boolean }): Promise<Sla> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a name.").max(80), teamId: optId, minPriority: z.number().int().min(0).max(3).optional(), kind: z.enum(["first_response", "resolution"]), targetHours: decimal({ int: 5, frac: 2, min: "positive", message: "Enter the number of hours (more than zero)." }), isActive: z.boolean().optional() }), input, UserError);
  return withTenant(ctx.tenantId, (tx) => {
    const vals: Record<string, unknown> = { name: d.name, kind: d.kind, target_hours: d.targetHours };
    if (d.teamId !== undefined) vals.team_id = d.teamId;
    if (d.minPriority !== undefined) vals.min_priority = d.minPriority;
    if (d.isActive !== undefined) vals.is_active = d.isActive;
    return d.id ? updateRow<Sla>(tx, ctx, catalogue, SLA, d.id, vals) : insertRow<Sla>(tx, ctx, catalogue, SLA, vals);
  }).catch(friendly);
}
export const deleteSla = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, SLA, id)).catch(friendly);

// ---------------------------------------------------------------- tickets

const ticketInput = z.object({
  subject: z.string().trim().min(1, "Give the ticket a subject.").max(300),
  description: text(8000),
  teamId: optId,
  priority: z.number().int().min(0).max(3).optional(),
  customerId: optId,
  customerEmail: z.union([z.literal(""), z.string().trim().email("Enter a valid email address."), z.null()]).transform((v) => v || null).optional(),
  assigneeId: optId,
  channel: z.enum(["manual", "email", "portal", "phone"]).optional(),
});
export type TicketInput = z.input<typeof ticketInput>;

/** The promised times for a ticket: the tightest first-response and resolution targets of the service levels that apply to its team and priority. */
export async function dueDatesTx(tx: Tx, teamId: string, priority: number, from: string): Promise<{ first: string | null; resolve: string | null }> {
  const r = await tx.query(
    `SELECT kind, min(target_hours) AS h FROM helpdesk_sla WHERE is_active AND (team_id IS NULL OR team_id = $1) AND min_priority <= $2 GROUP BY kind`,
    [teamId, priority],
  );
  const hours = (k: string) => r.rows.find((x) => x.kind === k)?.h as string | undefined;
  // Hours count only while the helpdesk is open, when working hours are set.
  const at = async (h: string | undefined) => (h ? addWorkingHoursTx(tx, from, h) : null);
  return { first: await at(hours("first_response")), resolve: await at(hours("resolution")) };
}

export async function pickAssigneeTx(tx: Tx, teamId: string): Promise<string | null> {
  const team = (await tx.query("SELECT assignment FROM helpdesk_team WHERE id = $1", [teamId])).rows[0];
  if (team?.assignment !== "balanced") return null;
  const r = await tx.query(
    `SELECT m.user_id FROM helpdesk_team_member m JOIN app_user u ON u.id = m.user_id AND u.is_active WHERE m.team_id = $1
      ORDER BY (SELECT count(*) FROM helpdesk_ticket t WHERE t.assignee_id = m.user_id AND t.closed_at IS NULL), u.name LIMIT 1`,
    [teamId],
  );
  return (r.rows[0]?.user_id as string | undefined) ?? null;
}

export async function createTicket(ctx: Ctx, raw: TicketInput): Promise<Ticket> {
  const d = check(ticketInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TICKET, "create");
    const teamId = d.teamId ?? ((await tx.query("SELECT id FROM helpdesk_team WHERE is_active ORDER BY name LIMIT 1")).rows[0]?.id as string | undefined);
    if (!teamId) throw new UserError("Add a helpdesk team first (Helpdesk → Setup).");
    const team = (await tx.query("SELECT is_active FROM helpdesk_team WHERE id = $1", [teamId])).rows[0];
    if (!team?.is_active) throw new UserError("That team isn't available.");
    const stage = (await tx.query("SELECT id FROM helpdesk_stage WHERE NOT is_closing ORDER BY seq, name LIMIT 1")).rows[0];
    if (!stage) throw new UserError("Add a ticket stage first (Helpdesk → Setup).");
    const now = (await tx.query("SELECT now()::text AS n")).rows[0].n as string;
    const priority = d.priority ?? 0;
    const due = await dueDatesTx(tx, teamId, priority, now);
    const assignee = d.assigneeId ?? (await pickAssigneeTx(tx, teamId));
    return insertRow<Ticket>(tx, ctx, catalogue, TICKET, {
      number: await nextNumber(tx, ctx.tenantId, "helpdesk.ticket", "TK"), subject: d.subject, description: d.description ?? null, team_id: teamId, stage_id: stage.id, priority, customer_id: d.customerId ?? null,
      customer_email: d.customerEmail ?? null, assignee_id: assignee, channel: d.channel ?? "manual", first_response_due: due.first, resolution_due: due.resolve, created_by: ctx.userId,
    });
  }).catch(friendly);
}

export async function updateTicket(ctx: Ctx, id: string, raw: Partial<TicketInput>): Promise<Ticket> {
  const d = check(ticketInput.partial(), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Ticket>(tx, ctx, catalogue, TICKET, id);
    const vals: Record<string, unknown> = {};
    const set = (k: string, v: unknown) => { if (v !== undefined) vals[k] = v; };
    set("subject", d.subject); set("description", d.description); set("customer_id", d.customerId); set("customer_email", d.customerEmail); set("assignee_id", d.assigneeId); set("channel", d.channel);
    if (d.teamId) set("team_id", d.teamId);
    if (d.priority !== undefined || d.teamId) {
      // A change of priority or team changes what was promised, counted from when the ticket was opened.
      const due = await dueDatesTx(tx, (d.teamId ?? cur.team_id), d.priority ?? cur.priority, cur.created_at);
      set("priority", d.priority); set("first_response_due", due.first); set("resolution_due", due.resolve);
    }
    return Object.keys(vals).length ? updateRow<Ticket>(tx, ctx, catalogue, TICKET, id, vals) : cur;
  }).catch(friendly);
}

export async function deleteTicket(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, TICKET, id)).catch(friendly);
}

/** Move a ticket to another stage. A closing stage finishes it (the time is kept for the service-level check); any other stage reopens it. */
export async function moveTicket(ctx: Ctx, id: string, stageId: string): Promise<Ticket> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Ticket>(tx, ctx, catalogue, TICKET, id);
    const st = (await tx.query("SELECT is_closing FROM helpdesk_stage WHERE id = $1", [stageId])).rows[0];
    if (!st) throw new UserError("That stage doesn't exist.");
    const vals: Record<string, unknown> = { stage_id: stageId };
    if (st.is_closing && !cur.closed_at) vals.closed_at = new Date().toISOString();
    if (!st.is_closing && cur.closed_at) vals.closed_at = null;
    const row = await updateRow<Ticket>(tx, ctx, catalogue, TICKET, id, vals);
    if (st.is_closing && !cur.closed_at) await requestRatingTx(tx, ctx.tenantId, id);
    return row;
  });
}

export async function closeTicket(ctx: Ctx, id: string): Promise<Ticket> {
  const stage = (await withTenant(ctx.tenantId, (tx) => tx.query("SELECT id FROM helpdesk_stage WHERE is_closing ORDER BY (name = 'Solved') DESC, seq LIMIT 1"))).rows[0];
  if (!stage) throw new UserError("Add a closing stage first (Helpdesk → Setup).");
  return moveTicket(ctx, id, stage.id);
}
export async function reopenTicket(ctx: Ctx, id: string): Promise<Ticket> {
  const stage = (await withTenant(ctx.tenantId, (tx) => tx.query("SELECT id FROM helpdesk_stage WHERE NOT is_closing ORDER BY seq OFFSET 1 LIMIT 1"))).rows[0] ?? (await withTenant(ctx.tenantId, (tx) => tx.query("SELECT id FROM helpdesk_stage WHERE NOT is_closing ORDER BY seq LIMIT 1"))).rows[0];
  if (!stage) throw new UserError("Add a ticket stage first (Helpdesk → Setup).");
  return moveTicket(ctx, id, stage.id);
}

export async function assignTicket(ctx: Ctx, id: string, userId: string | null): Promise<Ticket> {
  return updateTicket(ctx, id, { assigneeId: userId });
}

/** An agent answers the customer (the reply is kept on the ticket as a note). The first reply stops the first-response clock and a new ticket moves to the next stage. */
export async function respondToTicket(ctx: Ctx, id: string, body: string): Promise<Ticket> {
  const text = body.trim();
  if (!text) throw new UserError("Write your reply first.");
  const cur = await withTenant(ctx.tenantId, (tx) => getRow<Ticket>(tx, ctx, catalogue, TICKET, id));
  await withTenant(ctx.tenantId, (tx) => assertCan(tx, ctx, catalogue, TICKET, "write"));
  await addNote(ctx, catalogue, { entity: TICKET, recordId: id, body: text });
  return withTenant(ctx.tenantId, async (tx) => {
    const vals: Record<string, unknown> = {};
    if (!cur.first_response_at) vals.first_response_at = new Date().toISOString();
    if (!cur.assignee_id) vals.assignee_id = ctx.userId;
    const first = (await tx.query("SELECT id FROM helpdesk_stage WHERE NOT is_closing ORDER BY seq LIMIT 1")).rows[0];
    const second = (await tx.query("SELECT id FROM helpdesk_stage WHERE NOT is_closing ORDER BY seq OFFSET 1 LIMIT 1")).rows[0];
    if (first && second && cur.stage_id === first.id && !cur.closed_at) vals.stage_id = second.id;
    return Object.keys(vals).length ? updateRow<Ticket>(tx, ctx, catalogue, TICKET, id, vals) : cur;
  });
}

export interface TicketFilter { id?: string; q?: string; teamId?: string; stageId?: string; assigneeId?: string; mine?: boolean; unassigned?: boolean; priority?: number; open?: boolean; closed?: boolean; slaFailing?: boolean; customerId?: string; page?: number; pageSize?: number; sort?: "recent" | "priority" | "due" }

// Where a promise stands. Open tickets: ok, at risk (a quarter of the time or less is left) or failed. Finished ones: met or missed.
const status = (done: string, due: string, created: string) => `CASE WHEN t.${due} IS NULL THEN 'none'
  WHEN t.${done} IS NOT NULL THEN CASE WHEN t.${done} <= t.${due} THEN 'met' ELSE 'missed' END
  WHEN now() > t.${due} THEN 'failed'
  WHEN now() > t.${due} - (t.${due} - t.${created}) * 0.25 THEN 'at_risk' ELSE 'ok' END`;

export async function listTickets(ctx: Ctx, f: TicketFilter = {}): Promise<{ rows: TicketRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TICKET, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, TICKET, "read");
    const params: unknown[] = [...scope.params];
    const w = ["TRUE"];
    if (f.id) w.push(`t.id = $${params.push(f.id)}`);
    if (f.teamId) w.push(`t.team_id = $${params.push(f.teamId)}`);
    if (f.stageId) w.push(`t.stage_id = $${params.push(f.stageId)}`);
    if (f.assigneeId) w.push(`t.assignee_id = $${params.push(f.assigneeId)}`);
    if (f.mine) w.push(`t.assignee_id = $${params.push(ctx.userId)}`);
    if (f.unassigned) w.push("t.assignee_id IS NULL AND t.closed_at IS NULL");
    if (f.priority !== undefined) w.push(`t.priority >= $${params.push(f.priority)}`);
    if (f.open && !f.closed) w.push("t.closed_at IS NULL");
    if (f.closed && !f.open) w.push("t.closed_at IS NOT NULL");
    if (f.customerId) w.push(`t.customer_id = $${params.push(f.customerId)}`);
    if (f.slaFailing) w.push(`t.closed_at IS NULL AND ((t.first_response_at IS NULL AND now() > t.first_response_due) OR now() > t.resolution_due)`);
    if (f.q?.trim()) {
      const q = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(t.subject ILIKE ${q} OR t.number ILIKE ${q} OR p.name ILIKE ${q} OR t.customer_email ILIKE ${q})`);
    }
    const size = Math.min(f.pageSize ?? 25, 500);
    const order = f.sort === "priority" ? "t.priority DESC, t.created_at" : f.sort === "due" ? "LEAST(t.first_response_due, t.resolution_due) NULLS LAST, t.created_at" : "t.created_at DESC";
    const src = `(SELECT * FROM helpdesk_ticket WHERE ${scope.sql}) t JOIN helpdesk_team tm ON tm.id = t.team_id JOIN helpdesk_stage s ON s.id = t.stage_id LEFT JOIN app_user u ON u.id = t.assignee_id LEFT JOIN party p ON p.id = t.customer_id`;
    const rows = await tx.query(
      `SELECT t.id, t.number, t.subject, t.description, t.team_id, t.stage_id, t.priority, t.customer_id, t.customer_email, t.assignee_id, t.channel, t.first_response_at::text, t.closed_at::text, t.first_response_due::text, t.resolution_due::text,
              t.created_by, t.created_at::text, t.updated_at::text, tm.name AS team_name, s.name AS stage_name, u.name AS assignee_name, COALESCE(p.name, t.customer_email) AS customer_name, (t.closed_at IS NOT NULL) AS is_closed,
              ${status("first_response_at", "first_response_due", "created_at")} AS response_status, ${status("closed_at", "resolution_due", "created_at")} AS resolution_status
         FROM ${src} WHERE ${w.join(" AND ")} ORDER BY ${order}, t.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n FROM ${src} WHERE ${w.join(" AND ")}`, params);
    return { rows: rows.rows as TicketRow[], total: total.rows[0].n };
  });
}

export async function getTicket(ctx: Ctx, id: string): Promise<TicketRow> {
  const r = (await listTickets(ctx, { id, pageSize: 1 })).rows[0];
  if (!r) throw new UserError("That ticket doesn't exist.");
  return r;
}

export interface TeamStats { team_id: string; team_name: string; open: number; urgent: number; unassigned: number; failing: number; avg_first_response_hours: string | null; sla_hit_rate: string | null }

/** Per team: open tickets, urgent ones, unassigned, failing their promise, and over the last 30 days the average first answer time and the share of promises kept. */
export async function teamStats(ctx: Ctx): Promise<TeamStats[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TICKET, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, TICKET, "read");
    const r = await tx.query(
      `SELECT tm.id AS team_id, tm.name AS team_name,
              count(*) FILTER (WHERE t.closed_at IS NULL)::int AS open,
              count(*) FILTER (WHERE t.closed_at IS NULL AND t.priority >= 3)::int AS urgent,
              count(*) FILTER (WHERE t.closed_at IS NULL AND t.assignee_id IS NULL)::int AS unassigned,
              count(*) FILTER (WHERE t.closed_at IS NULL AND ((t.first_response_at IS NULL AND now() > t.first_response_due) OR now() > t.resolution_due))::int AS failing,
              round(avg(extract(epoch FROM (t.first_response_at - t.created_at)) / 3600) FILTER (WHERE t.first_response_at IS NOT NULL AND t.created_at > now() - interval '30 days')::numeric, 1)::text AS avg_first_response_hours,
              round(100.0 * count(*) FILTER (WHERE t.created_at > now() - interval '30 days' AND ((t.first_response_due IS NOT NULL AND (t.first_response_at IS NOT NULL AND t.first_response_at <= t.first_response_due)) OR (t.resolution_due IS NOT NULL AND t.closed_at IS NOT NULL AND t.closed_at <= t.resolution_due)))
                    / NULLIF(count(*) FILTER (WHERE t.created_at > now() - interval '30 days' AND (t.first_response_due IS NOT NULL OR t.resolution_due IS NOT NULL) AND (t.first_response_at IS NOT NULL OR t.closed_at IS NOT NULL OR now() > LEAST(t.first_response_due, t.resolution_due))), 0), 0)::text AS sla_hit_rate
         FROM helpdesk_team tm LEFT JOIN (SELECT * FROM helpdesk_ticket WHERE ${scope.sql}) t ON t.team_id = tm.id WHERE tm.is_active GROUP BY tm.id, tm.name ORDER BY tm.name`,
      scope.params,
    );
    return r.rows;
  });
}

export async function listAgents(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TICKET, "read");
    return (await tx.query("SELECT id, name FROM app_user WHERE is_active ORDER BY name")).rows;
  });
}

export type TicketReportBy = "team" | "stage" | "assignee" | "channel" | "priority";
export interface TicketReportRow {
  key: string;
  label: string;
  tickets: number;
  open: number;
  closed: number;
  avg_first_response_hours: string | null;
  avg_resolution_hours: string | null;
  /** First answers and resolutions that came in time, and late ones, against the promised times. */
  on_time: number;
  late: number;
}

/** Tickets added up by one dimension (the Tickets Analysis and SLA Status reports). `days` limits to recently opened tickets. */
export async function ticketReport(ctx: Ctx, f: { by: TicketReportBy; days?: number }): Promise<TicketReportRow[]> {
  const expr = { team: "tm.name", stage: "s.name", assignee: "COALESCE(u.name, '-')", channel: "t.channel", priority: "t.priority::text" }[f.by];
  if (!expr) throw new UserError("Cannot group by that.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TICKET, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, TICKET, "read");
    const params: unknown[] = [...scope.params];
    const recent = f.days ? `WHERE t.created_at > now() - make_interval(days => $${params.push(f.days)}::int)` : "";
    const { rows } = await tx.query(
      `SELECT ${expr} AS key, ${expr} AS label, count(*)::int AS tickets,
              count(*) FILTER (WHERE t.closed_at IS NULL)::int AS open, count(*) FILTER (WHERE t.closed_at IS NOT NULL)::int AS closed,
              round(avg(extract(epoch FROM (t.first_response_at - t.created_at)) / 3600) FILTER (WHERE t.first_response_at IS NOT NULL)::numeric, 1)::text AS avg_first_response_hours,
              round(avg(extract(epoch FROM (t.closed_at - t.created_at)) / 3600) FILTER (WHERE t.closed_at IS NOT NULL)::numeric, 1)::text AS avg_resolution_hours,
              count(*) FILTER (WHERE (t.first_response_due IS NOT NULL AND t.first_response_at <= t.first_response_due) OR (t.resolution_due IS NOT NULL AND t.closed_at <= t.resolution_due))::int AS on_time,
              count(*) FILTER (WHERE (t.first_response_due IS NOT NULL AND (t.first_response_at > t.first_response_due OR (t.first_response_at IS NULL AND now() > t.first_response_due)))
                                  OR (t.resolution_due IS NOT NULL AND (t.closed_at > t.resolution_due OR (t.closed_at IS NULL AND now() > t.resolution_due))))::int AS late
         FROM (SELECT * FROM helpdesk_ticket WHERE ${scope.sql}) t JOIN helpdesk_team tm ON tm.id = t.team_id JOIN helpdesk_stage s ON s.id = t.stage_id LEFT JOIN app_user u ON u.id = t.assignee_id
         ${recent} GROUP BY 1 ORDER BY count(*) DESC, 1`,
      params,
    );
    return rows as TicketReportRow[];
  });
}
