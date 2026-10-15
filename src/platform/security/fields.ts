import type { Tx } from "../db/pool";
import { effectiveGroups, ForbiddenError, type Ctx } from "./authorize";

/**
 * Field-level permissions. A rule limits who may read or change one field of a kind of record, on top of the record's own
 * permissions. Reading needs one of the rule's read groups; changing needs one of its write groups, and you can't change
 * what you can't see. Rules only ever narrow access: with no rule, the record's permissions decide.
 */
export interface FieldAccess {
  /** Fields this person may not see. */
  hidden: string[];
  /** Fields this person may see but not change (includes the hidden ones). */
  locked: string[];
}

export async function fieldAccessTx(tx: Tx, ctx: Ctx, entity: string): Promise<FieldAccess> {
  const rules = (await tx.query("SELECT field, read_groups, write_groups FROM field_rule WHERE entity = $1", [entity])).rows as { field: string; read_groups: string[]; write_groups: string[] }[];
  if (!rules.length) return { hidden: [], locked: [] };
  const held = new Set((await effectiveGroups(tx, ctx.userId)).map((g) => g.key));
  const holdsAny = (keys: string[]) => keys.some((k) => held.has(k));
  const hidden: string[] = [];
  const locked: string[] = [];
  for (const r of rules) {
    const cannotRead = r.read_groups.length > 0 && !holdsAny(r.read_groups);
    const cannotWrite = r.write_groups.length > 0 && !holdsAny(r.write_groups);
    if (cannotRead) hidden.push(r.field);
    if (cannotRead || cannotWrite) locked.push(r.field);
  }
  return { hidden, locked };
}

/** Remove the fields this person may not see from rows about to be shown to them. */
export async function redactRows<T extends object>(tx: Tx, ctx: Ctx, entity: string, rows: T[]): Promise<T[]> {
  const { hidden } = await fieldAccessTx(tx, ctx, entity);
  if (!hidden.length) return rows;
  return rows.map((r) => {
    const copy = { ...r } as Record<string, unknown>;
    for (const f of hidden) delete copy[f];
    return copy as T;
  });
}

/**
 * Apply the rules to values about to be written. "reject" refuses a change to a locked field; "ignore" drops locked fields
 * (for screens that already show them read-only). A value equal to what is stored is not a change.
 */
export async function guardWrite(tx: Tx, ctx: Ctx, entity: string, values: Record<string, unknown>, current: Record<string, unknown> | null, mode: "reject" | "ignore"): Promise<Record<string, unknown>> {
  const { locked } = await fieldAccessTx(tx, ctx, entity);
  if (!locked.length) return values;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (!locked.includes(k)) { out[k] = v; continue; }
    if (current && String(current[k] ?? "") === String(v ?? "")) continue; // not a change
    if (mode === "reject" && current) throw new ForbiddenError(entity, `change ${k}`);
    // On a new record, or in "ignore" mode, the field simply keeps its default or current value.
  }
  return out;
}

// ---------------------------------------------------------------- managing the rules

import { withTenant } from "../db/tx";
import type { Catalogue } from "../modules/catalogue";
import { assertGroup } from "./authorize";

export interface FieldRule { id: string; entity: string; field: string; read_groups: string[]; write_groups: string[] }

/** The columns of a kind of record a rule can be put on (not its id, owner or timestamps). */
export async function ruleableFields(ctx: Ctx, cat: Catalogue, entity: string): Promise<string[]> {
  const table = cat.entityTable(entity);
  if (!table) return [];
  return withTenant(ctx.tenantId, async (tx) =>
    (await tx.query("SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND column_name NOT IN ('id', 'tenant_id', 'created_at', 'updated_at', 'created_by') ORDER BY ordinal_position", [table])).rows.map((r) => r.column_name as string),
  );
}

export async function listFieldRules(ctx: Ctx): Promise<FieldRule[]> {
  return withTenant(ctx.tenantId, async (tx) => (await tx.query("SELECT id, entity, field, read_groups, write_groups FROM field_rule ORDER BY entity, field")).rows);
}

/**
 * Set who may read and change a field. Empty lists remove the limit (and the rule). Only security administrators.
 * Saving a rule that would lock the person saving it out of their own field is allowed: it is their decision.
 */
export async function setFieldRule(ctx: Ctx, cat: Catalogue, input: { entity: string; field: string; readGroups: string[]; writeGroups: string[] }): Promise<void> {
  if (!(await ruleableFields(ctx, cat, input.entity)).includes(input.field)) throw new Error("That field doesn't exist on these records.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertGroup(tx, ctx.userId, "base.security_admin");
    const known = new Set((await tx.query("SELECT key FROM perm_group")).rows.map((r) => r.key as string));
    for (const g of [...input.readGroups, ...input.writeGroups]) if (!known.has(g)) throw new Error(`Unknown permission group "${g}".`);
    if (!input.readGroups.length && !input.writeGroups.length) {
      await tx.query("DELETE FROM field_rule WHERE entity = $1 AND field = $2", [input.entity, input.field]);
    } else {
      await tx.query(
        `INSERT INTO field_rule (tenant_id, entity, field, read_groups, write_groups) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (tenant_id, entity, field) DO UPDATE SET read_groups = EXCLUDED.read_groups, write_groups = EXCLUDED.write_groups`,
        [ctx.tenantId, input.entity, input.field, input.readGroups, input.writeGroups],
      );
    }
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'field_rule.set',$3,NULL,$4)", [ctx.tenantId, ctx.userId, input.entity, JSON.stringify(input)]);
  });
}
