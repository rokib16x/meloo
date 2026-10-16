import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { check } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, assertCanActAt, assertRowAccess, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const TEAM = "crm.team";
const RULE = "crm.score_rule";
const LEAD = "crm.lead";

// ---------------------------------------------------------------- team members and automatic assignment

export interface TeamWithMembers { id: string; name: string; leader_id: string | null; is_active: boolean; assignment: "manual" | "balanced"; members: { id: string; name: string }[] }

export async function listTeamsWithMembers(ctx: Ctx): Promise<TeamWithMembers[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TEAM, "read");
    const { rows } = await tx.query(
      `SELECT t.id, t.name, t.leader_id, t.is_active, t.assignment,
              COALESCE((SELECT json_agg(json_build_object('id', u.id, 'name', u.name) ORDER BY u.name) FROM crm_team_member m JOIN app_user u ON u.id = m.user_id WHERE m.team_id = t.id), '[]') AS members
         FROM crm_team t ORDER BY t.name`,
    );
    return rows as TeamWithMembers[];
  });
}

/** Who is on a team and whether new leads are handed out automatically to whoever has the fewest open deals. */
export async function setTeamMembers(ctx: Ctx, teamId: string, input: { memberIds: string[]; assignment: "manual" | "balanced" }): Promise<void> {
  const d = check(z.object({ memberIds: z.array(z.string().uuid()).max(100), assignment: z.enum(["manual", "balanced"]) }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await updateRow(tx, ctx, catalogue, TEAM, teamId, { assignment: d.assignment });
    const ids = [...new Set(d.memberIds)];
    const ok = await tx.query("SELECT count(*)::int AS n FROM app_user WHERE id = ANY($1::uuid[]) AND is_active", [ids]);
    if (ok.rows[0].n !== ids.length) throw new UserError("One of the people chosen isn't available.");
    await tx.query("DELETE FROM crm_team_member WHERE team_id = $1", [teamId]);
    for (const u of ids) await tx.query("INSERT INTO crm_team_member (tenant_id, team_id, user_id) VALUES ($1,$2,$3)", [ctx.tenantId, teamId, u]);
  });
}

/** For a team that hands leads out: the member with the fewest open deals, the earliest name first on a tie. Null when the team is manual or empty. */
export async function pickTeamOwnerTx(tx: Tx, teamId: string): Promise<string | null> {
  const t = await tx.query("SELECT assignment FROM crm_team WHERE id = $1 AND is_active", [teamId]);
  if (t.rows[0]?.assignment !== "balanced") return null;
  const r = await tx.query(
    `SELECT u.id FROM crm_team_member m JOIN app_user u ON u.id = m.user_id AND u.is_active
      ORDER BY (SELECT count(*) FROM crm_lead l WHERE l.owner_id = u.id AND l.state = 'open'), u.name, u.id LIMIT 1`,
  );
  return (r.rows[0]?.id as string | undefined) ?? null;
}

// ---------------------------------------------------------------- scoring

export interface ScoreRule { id: string; name: string; field: "source" | "expected_revenue" | "priority" | "has_email" | "has_phone" | "has_company"; value: string | null; points: number; is_active: boolean }
const NUMERIC_FIELDS = ["expected_revenue", "priority"];

export async function listScoreRules(ctx: Ctx): Promise<ScoreRule[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RULE, "read");
    return (await tx.query("SELECT id, name, field, value, points, is_active FROM crm_score_rule ORDER BY field, name")).rows as ScoreRule[];
  });
}

const ruleInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "Give the rule a name.").max(80),
  field: z.enum(["source", "expected_revenue", "priority", "has_email", "has_phone", "has_company"], { message: "Choose what to look at." }),
  value: z.string().trim().max(80).optional(),
  points: z.coerce.number().int("Points must be a whole number.").min(-100).max(100).refine((n) => n !== 0, "Points can't be zero."),
  isActive: z.boolean().optional(),
});

/** Add or change a scoring rule, then score every open lead again. */
export async function saveScoreRule(ctx: Ctx, raw: z.input<typeof ruleInput>): Promise<ScoreRule> {
  const d = check(ruleInput, raw, UserError);
  if (NUMERIC_FIELDS.includes(d.field) && !/^\d+(\.\d+)?$/.test(d.value ?? "")) throw new UserError("Enter a number to compare with.");
  if (d.field === "source" && !(d.value ?? "").trim()) throw new UserError("Enter the source, for example website.");
  return withTenant(ctx.tenantId, async (tx) => {
    const v = { name: d.name, field: d.field, value: ["has_email", "has_phone", "has_company"].includes(d.field) ? null : d.value ?? null, points: d.points, ...(d.isActive !== undefined ? { is_active: d.isActive } : {}) };
    const rule = d.id ? await updateRow<ScoreRule>(tx, ctx, catalogue, RULE, d.id, v) : await insertRow<ScoreRule>(tx, ctx, catalogue, RULE, v);
    await rescoreTx(tx);
    return rule;
  });
}

export async function deleteScoreRule(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await deleteRow(tx, ctx, catalogue, RULE, id);
    await rescoreTx(tx);
  });
}

const SCORE_SQL = `COALESCE((SELECT sum(r.points) FROM crm_score_rule r WHERE r.is_active AND (
    (r.field = 'source' AND lower(COALESCE(l.source, '')) = lower(r.value))
 OR (r.field = 'expected_revenue' AND l.expected_revenue >= r.value::numeric)
 OR (r.field = 'priority' AND l.priority >= r.value::numeric)
 OR (r.field = 'has_email' AND btrim(COALESCE(l.email, '')) <> '')
 OR (r.field = 'has_phone' AND btrim(COALESCE(l.phone, '')) <> '')
 OR (r.field = 'has_company' AND btrim(COALESCE(l.company_name, '')) <> ''))), 0)`;

/** Work out one lead's score from the active rules. */
export async function scoreLeadTx(tx: Tx, leadId: string): Promise<void> {
  await tx.query(`UPDATE crm_lead l SET score = ${SCORE_SQL} WHERE l.id = $1`, [leadId]);
}
async function rescoreTx(tx: Tx): Promise<void> {
  await tx.query(`UPDATE crm_lead l SET score = ${SCORE_SQL} WHERE l.state = 'open'`);
}

// ---------------------------------------------------------------- duplicates and merging

export interface DuplicateGroup { reason: "email" | "phone"; key: string; leads: { id: string; number: string; name: string; kind: string; owner_name: string | null; expected_revenue: string }[] }

const digits = "regexp_replace(COALESCE(l.phone, ''), '[^0-9]', '', 'g')";

/** Open leads that share an email address or a phone number, in groups the person can merge. */
export async function duplicateGroups(ctx: Ctx, onlyLeadId?: string): Promise<DuplicateGroup[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LEAD, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, LEAD, "read");
    const out: DuplicateGroup[] = [];
    for (const [reason, expr, guard] of [["email", "lower(btrim(l.email))", "btrim(COALESCE(l.email, '')) <> ''"], ["phone", digits, `length(${digits}) >= 7`]] as const) {
      const params: unknown[] = [...scope.params];
      const only = onlyLeadId ? `AND ${expr} IN (SELECT ${expr} FROM crm_lead l WHERE l.id = $${params.push(onlyLeadId)})` : "";
      const { rows } = await tx.query(
        `WITH open AS (SELECT * FROM crm_lead WHERE state = 'open' AND ${scope.sql})
         SELECT ${expr} AS key, json_agg(json_build_object('id', l.id, 'number', l.number, 'name', l.name, 'kind', l.kind, 'owner_name', u.name, 'expected_revenue', l.expected_revenue::text) ORDER BY l.created_at, l.id) AS leads
           FROM open l LEFT JOIN app_user u ON u.id = l.owner_id WHERE ${guard} ${only} GROUP BY 1 HAVING count(*) > 1 ORDER BY 1`,
        params,
      );
      for (const r of rows) out.push({ reason, key: r.key, leads: r.leads });
    }
    return out;
  });
}

/**
 * Merge leads into one. The kept lead fills any blank detail from the others (email, phone, company, contact, source, notes), keeps the larger expected revenue,
 * and takes over their tags and planned activities and a copy of their notes; each merged lead is then deleted and a note on the kept one says what was merged.
 */
export async function mergeLeads(ctx: Ctx, keepId: string, mergeIds: string[]): Promise<void> {
  const ids = [...new Set(mergeIds)].filter((i) => i !== keepId);
  if (!ids.length) throw new UserError("Choose at least one other lead to merge into this one.");
  await withTenant(ctx.tenantId, async (tx) => {
    // Merging has its own permission: a salesperson may tidy duplicates they can change without being allowed to delete leads in general.
    await assertCanActAt(tx, ctx, catalogue, LEAD, "merge", null);
    await assertRowAccess(tx, ctx, catalogue, LEAD, "write", keepId);
    const keep = await getRow<Record<string, unknown> & { id: string; state: string; number: string }>(tx, ctx, catalogue, LEAD, keepId);
    if (keep.state !== "open") throw new UserError("Only an open lead can take others in.");
    const labels: string[] = [];
    for (const id of ids) {
      await assertRowAccess(tx, ctx, catalogue, LEAD, "write", id);
      const o = await getRow<Record<string, unknown> & { id: string; state: string; number: string }>(tx, ctx, catalogue, LEAD, id);
      if (o.state !== "open") throw new UserError(`${o.number} is closed and can't be merged.`);
      await tx.query(
        `UPDATE crm_lead k SET email = COALESCE(NULLIF(k.email, ''), o.email), phone = COALESCE(NULLIF(k.phone, ''), o.phone), company_name = COALESCE(NULLIF(k.company_name, ''), o.company_name),
                contact_name = COALESCE(NULLIF(k.contact_name, ''), o.contact_name), contact_id = COALESCE(k.contact_id, o.contact_id), source = COALESCE(NULLIF(k.source, ''), o.source),
                notes = CASE WHEN COALESCE(k.notes, '') = '' THEN o.notes WHEN COALESCE(o.notes, '') = '' THEN k.notes ELSE k.notes || E'\\n' || o.notes END,
                expected_revenue = greatest(k.expected_revenue, o.expected_revenue), priority = greatest(k.priority, o.priority), updated_at = now()
           FROM crm_lead o WHERE k.id = $1 AND o.id = $2`,
        [keepId, id],
      );
      await tx.query("INSERT INTO crm_lead_tag (tenant_id, lead_id, tag_id) SELECT tenant_id, $1, tag_id FROM crm_lead_tag WHERE lead_id = $2 ON CONFLICT DO NOTHING", [keepId, id]);
      // Notes are never rewritten, so each one is copied onto the kept lead under the number it came from.
      await tx.query("INSERT INTO record_note (tenant_id, entity, record_id, body, author_id) SELECT tenant_id, entity, $1, '[' || $4::text || '] ' || body, author_id FROM record_note WHERE entity = $3 AND record_id = $2 ORDER BY created_at", [keepId, id, LEAD, o.number]);
      await tx.query("UPDATE record_activity SET record_id = $1 WHERE entity = $3 AND record_id = $2", [keepId, id, LEAD]);
      labels.push(`${o.number} ${o.name}`);
      await tx.query("DELETE FROM crm_lead WHERE id = $1", [id]);
      await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'crm.lead.merge',$3,$4,$5)", [ctx.tenantId, ctx.userId, LEAD, id, JSON.stringify({ into: keepId })]);
    }
    await tx.query("INSERT INTO record_note (tenant_id, entity, record_id, body, author_id) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, LEAD, keepId, `Merged: ${labels.join(", ")}`, ctx.userId]);
    await scoreLeadTx(tx, keepId);
  });
}
