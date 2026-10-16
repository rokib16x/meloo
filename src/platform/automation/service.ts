import type { Tx } from "../db/pool";
import { withTenant } from "../db/tx";
import { UserError } from "../errors";
import type { Catalogue } from "../modules/catalogue";
import { assertGroup, type Ctx } from "../security/authorize";

export const CONDITION_OPS = ["eq", "ne", "gt", "lt", "contains", "set", "empty", "changed"] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];
export interface Condition { field: string; op: ConditionOp; value?: string }
export interface AutomationRule {
  id: string; name: string; entity: string; trigger: "created" | "updated"; conditions: Condition[]; action: "activity" | "note"; kind: string; summary: string; due_days: number;
  assignee_mode: "actor" | "user" | "field"; assignee_user_id: string | null; assignee_field: string | null; is_active: boolean; run_count: number; last_run_at: string | null;
}

const COLS = "id, name, entity, trigger, conditions, action, kind, summary, due_days, assignee_mode, assignee_user_id, assignee_field, is_active, run_count, last_run_at::text";

// ---------------------------------------------------------------- running

const num = (v: unknown): number | null => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

/** Does one condition hold for this record? `changed` is the list of fields the update touched. */
export function conditionHolds(c: Condition, row: Record<string, unknown>, changed: string[]): boolean {
  const v = row[c.field];
  const want = c.value ?? "";
  const text = v === null || v === undefined ? "" : String(v);
  switch (c.op) {
    case "set": return text !== "";
    case "empty": return text === "";
    case "changed": return changed.includes(c.field);
    case "eq": return text === want;
    case "ne": return text !== want;
    case "contains": return text.toLowerCase().includes(want.toLowerCase());
    case "gt": { const a = num(v), b = num(want); return a !== null && b !== null ? a > b : text > want; }
    case "lt": { const a = num(v), b = num(want); return a !== null && b !== null ? a < b : text < want; }
  }
}

const fill = (template: string, row: Record<string, unknown>): string =>
  template.replace(/\{([a-z][a-z0-9_]*)\}/g, (_m, f: string) => (row[f] === null || row[f] === undefined ? "" : String(row[f]))).replace(/\s+/g, " ").trim();

/**
 * Called by the shared data layer after a record is created or changed, inside the same transaction.
 * Matching rules plan an activity or leave a note on the record. Rules only add to a record's conversation,
 * so they cannot loop, and one that cannot run (say, its assignee was deactivated) falls back to the person who made the change.
 */
export async function runAutomations(tx: Tx, ctx: Ctx, entity: string, trigger: "created" | "updated", row: Record<string, unknown>, changed: string[] = []): Promise<void> {
  const rules = (await tx.query(`SELECT ${COLS} FROM automation_rule WHERE entity = $1 AND trigger = $2 AND is_active`, [entity, trigger])).rows as AutomationRule[];
  for (const r of rules) {
    if (!r.conditions.every((c) => conditionHolds(c, row, changed))) continue;
    const text = fill(r.summary, row).slice(0, 300);
    if (!text) continue;
    const recordId = row.id as string;
    if (r.action === "note") {
      await tx.query("INSERT INTO record_note (tenant_id, entity, record_id, body, author_id) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, entity, recordId, text, ctx.userId]);
    } else {
      let assignee = ctx.userId;
      const wanted = r.assignee_mode === "user" ? r.assignee_user_id : r.assignee_mode === "field" ? (row[r.assignee_field ?? ""] as string | null | undefined) : null;
      if (wanted && /^[0-9a-f-]{36}$/i.test(String(wanted))) {
        const ok = await tx.query("SELECT 1 FROM app_user WHERE id = $1 AND is_active", [wanted]);
        if (ok.rowCount === 1) assignee = String(wanted);
      }
      // The same open activity is not planned twice for one record by one rule.
      const dup = await tx.query("SELECT 1 FROM record_activity WHERE entity = $1 AND record_id = $2 AND summary = $3 AND done_at IS NULL", [entity, recordId, text]);
      if (dup.rowCount) continue;
      await tx.query(
        "INSERT INTO record_activity (tenant_id, entity, record_id, kind, summary, due_on, assignee_id, created_by) VALUES ($1,$2,$3,$4,$5,current_date + $6::int,$7,$8)",
        [ctx.tenantId, entity, recordId, r.kind, text, r.due_days, assignee, ctx.userId],
      );
    }
    await tx.query("UPDATE automation_rule SET run_count = run_count + 1, last_run_at = now() WHERE id = $1", [r.id]);
  }
}

// ---------------------------------------------------------------- managing the rules (security administrators)

export async function listRules(ctx: Ctx): Promise<AutomationRule[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertGroup(tx, ctx.userId, "base.security_admin");
    return (await tx.query(`SELECT ${COLS} FROM automation_rule ORDER BY entity, name`)).rows as AutomationRule[];
  });
}

export interface RuleInput { id?: string; name: string; entity: string; trigger: string; conditions?: Condition[]; action: string; kind?: string; summary: string; dueDays?: number; assigneeMode?: string; assigneeUserId?: string; assigneeField?: string; isActive?: boolean }

export async function saveRule(ctx: Ctx, cat: Catalogue, input: RuleInput): Promise<string> {
  const name = input.name.trim();
  if (!name) throw new UserError("Give the rule a name.");
  const table = cat.entityTable(input.entity);
  if (!table) throw new UserError("Choose a kind of record.");
  if (input.trigger !== "created" && input.trigger !== "updated") throw new UserError("Choose when it should run.");
  if (input.action !== "activity" && input.action !== "note") throw new UserError("Choose what it should do.");
  const summary = input.summary.trim();
  if (!summary) throw new UserError("Say what the activity or note should say.");
  const due = Math.trunc(input.dueDays ?? 0);
  if (!(due >= 0 && due <= 365)) throw new UserError("Days until due must be between 0 and 365.");
  const mode = input.assigneeMode === "user" || input.assigneeMode === "field" ? input.assigneeMode : "actor";
  const conditions = (input.conditions ?? []).filter((c) => c.field.trim());
  return withTenant(ctx.tenantId, async (tx) => {
    await assertGroup(tx, ctx.userId, "base.security_admin");
    const cols = new Set((await tx.query("SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1", [table])).rows.map((r) => r.column_name as string));
    for (const c of conditions) {
      if (!cols.has(c.field)) throw new UserError(`"${c.field}" isn't a field of that kind of record.`);
      if (!CONDITION_OPS.includes(c.op)) throw new UserError("Choose how to compare each condition.");
    }
    if (mode === "field" && !cols.has(input.assigneeField ?? "")) throw new UserError("Choose which field holds the person to assign to.");
    if (mode === "user") {
      const u = await tx.query("SELECT 1 FROM app_user WHERE id = $1 AND is_active", [input.assigneeUserId ?? null]);
      if (u.rowCount !== 1) throw new UserError("Choose who to assign to.");
    }
    const v = [name, input.entity, input.trigger, JSON.stringify(conditions), input.action, input.kind ?? "todo", summary.slice(0, 300), due, mode, mode === "user" ? input.assigneeUserId : null, mode === "field" ? input.assigneeField : null, input.isActive ?? true];
    let id = input.id ?? "";
    if (id) {
      const r = await tx.query("UPDATE automation_rule SET name=$2, entity=$3, trigger=$4, conditions=$5, action=$6, kind=$7, summary=$8, due_days=$9, assignee_mode=$10, assignee_user_id=$11, assignee_field=$12, is_active=$13 WHERE id=$1 RETURNING id", [id, ...v]);
      if (r.rowCount !== 1) throw new UserError("That rule doesn't exist.");
    } else {
      const r = await tx.query("INSERT INTO automation_rule (tenant_id, name, entity, trigger, conditions, action, kind, summary, due_days, assignee_mode, assignee_user_id, assignee_field, is_active, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id", [ctx.tenantId, ...v, ctx.userId]);
      id = r.rows[0].id as string;
    }
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'automation.save','automation_rule',$3,$4)", [ctx.tenantId, ctx.userId, id, JSON.stringify({ name })]);
    return id;
  });
}

export async function deleteRule(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertGroup(tx, ctx.userId, "base.security_admin");
    await tx.query("DELETE FROM automation_rule WHERE id = $1", [id]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'automation.delete','automation_rule',$3,'{}')", [ctx.tenantId, ctx.userId, id]);
  });
}
