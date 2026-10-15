import { z } from "zod";
import type { Catalogue } from "../modules/catalogue";
import { withTenant } from "../db/tx";
import { assertGroup, assertRowAccess, ForbiddenError, scopedWhere, assertCan, type Ctx } from "../security/authorize";

export class FieldError extends Error {}

export type FieldType = "text" | "multiline" | "number" | "date" | "boolean" | "select";
export interface CustomField { id: string; entity: string; key: string; label: string; type: FieldType; options: string[]; required: boolean; help: string | null; sequence: number; is_active: boolean }
export type FieldValue = string | number | boolean | null;

export const slugify = (label: string): string => {
  const s = label.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  return /^[a-z]/.test(s) ? s : `f_${s}`.slice(0, 40);
};

const MANAGE = "base.security_admin";

const defInput = z.object({
  entity: z.string().min(1),
  label: z.string().trim().min(1, "Give the field a name.").max(80),
  type: z.enum(["text", "multiline", "number", "date", "boolean", "select"]),
  options: z.array(z.string().trim().min(1).max(60)).max(50).default([]),
  required: z.boolean().default(false),
  help: z.string().trim().max(200).optional(),
});

/** Add a field to a kind of record. Only people who manage security and roles do this. The key comes from the name and never changes. */
export async function createField(ctx: Ctx, cat: Catalogue, raw: z.input<typeof defInput>): Promise<CustomField> {
  const p = defInput.safeParse(raw);
  if (!p.success) throw new FieldError(p.error.issues[0]?.message ?? "Check the details.");
  const d = p.data;
  if (!cat.entityTable(d.entity)) throw new FieldError("That kind of record doesn't exist.");
  if (d.type === "select" && d.options.length < 2) throw new FieldError("A choice field needs at least two choices.");
  if (d.type === "select" && new Set(d.options.map((o) => o.toLowerCase())).size !== d.options.length) throw new FieldError("The choices must all be different.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertGroup(tx, ctx.userId, MANAGE);
    const key = slugify(d.label);
    const clash = await tx.query("SELECT 1 FROM custom_field WHERE entity = $1 AND key = $2", [d.entity, key]);
    if (clash.rowCount) throw new FieldError("There is already a field with that name on these records.");
    const seq = (await tx.query("SELECT COALESCE(max(sequence), 0) + 10 AS n FROM custom_field WHERE entity = $1", [d.entity])).rows[0].n as number;
    const r = await tx.query("INSERT INTO custom_field (tenant_id, entity, key, label, type, options, required, help, sequence) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *", [ctx.tenantId, d.entity, key, d.label, d.type, JSON.stringify(d.options), d.required, d.help ?? null, seq]);
    return r.rows[0] as CustomField;
  });
}

/** Change what a field says or whether it is shown. Its kind can't change once people have entered values. */
export async function updateField(ctx: Ctx, id: string, patch: { label?: string; help?: string; options?: string[]; required?: boolean; isActive?: boolean; type?: FieldType }): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertGroup(tx, ctx.userId, MANAGE);
    const f = (await tx.query("SELECT type FROM custom_field WHERE id = $1", [id])).rows[0];
    if (!f) throw new FieldError("That field doesn't exist.");
    if (patch.type && patch.type !== f.type) {
      const used = await tx.query("SELECT 1 FROM custom_value WHERE field_id = $1 LIMIT 1", [id]);
      if (used.rowCount) throw new FieldError("People have already filled this in, so its kind can't change. Add a new field instead.");
    }
    if (patch.label !== undefined && !patch.label.trim()) throw new FieldError("Give the field a name.");
    await tx.query(
      `UPDATE custom_field SET label = COALESCE($2, label), help = COALESCE($3, help), options = COALESCE($4::jsonb, options), required = COALESCE($5, required), is_active = COALESCE($6, is_active), type = COALESCE($7, type) WHERE id = $1`,
      [id, patch.label?.trim() ?? null, patch.help ?? null, patch.options ? JSON.stringify(patch.options) : null, patch.required ?? null, patch.isActive ?? null, patch.type ?? null],
    );
  });
}

export async function listFields(ctx: Ctx, entity?: string, opts: { includeInactive?: boolean } = {}): Promise<CustomField[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    const r = await tx.query(`SELECT * FROM custom_field WHERE ($1::text IS NULL OR entity = $1) ${opts.includeInactive ? "" : "AND is_active"} ORDER BY entity, sequence, label`, [entity ?? null]);
    return r.rows;
  });
}

function coerce(f: CustomField, raw: unknown): FieldValue {
  if (raw === null || raw === undefined || raw === "") return null;
  switch (f.type) {
    case "text": { const s = String(raw).trim(); if (!s) return null; if (s.length > 500) throw new FieldError(`${f.label} is too long (500 characters at most).`); return s; }
    case "multiline": { const s = String(raw).trim(); if (!s) return null; if (s.length > 4000) throw new FieldError(`${f.label} is too long (4000 characters at most).`); return s; }
    case "number": {
      const s = String(raw).trim().replace(/,/g, "");
      if (!/^-?\d{1,15}(\.\d{1,6})?$/.test(s)) throw new FieldError(`${f.label} must be a number.`);
      return Number(s);
    }
    case "date": {
      const s = String(raw).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new FieldError(`${f.label} must be a date (YYYY-MM-DD).`);
      return s;
    }
    case "boolean": return raw === true || raw === "true" || raw === "on" || raw === "yes" || raw === 1;
    case "select": {
      const s = String(raw).trim();
      if (!f.options.includes(s)) throw new FieldError(`${f.label}: choose one of ${f.options.join(", ")}.`);
      return s;
    }
  }
}

export interface FieldWithValue extends CustomField { value: FieldValue }

/** The fields of a record with their values, for people who may read the record. */
export async function getValues(ctx: Ctx, cat: Catalogue, entity: string, recordId: string): Promise<FieldWithValue[]> {
  const table = cat.entityTable(entity);
  if (!table) throw new FieldError("That kind of record doesn't exist.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, cat, entity, "read");
    const where = await scopedWhere(tx, ctx, cat, entity, "read", 2);
    const row = await tx.query(`SELECT 1 FROM "${table}" WHERE id = $1 AND ${where.sql}`, [recordId, ...where.params]);
    if (row.rowCount !== 1) throw new ForbiddenError(entity, "read");
    const r = await tx.query(
      `SELECT f.*, v.value FROM custom_field f LEFT JOIN custom_value v ON v.field_id = f.id AND v.record_id = $2 WHERE f.entity = $1 AND f.is_active ORDER BY f.sequence, f.label`,
      [entity, recordId],
    );
    return r.rows.map((x) => ({ ...x, value: x.value ?? null }));
  });
}

/**
 * Save the values entered for a record. Needs permission to change the record. Every value is checked against its field's kind,
 * required fields must have a value, and only fields that are switched on and belong to this kind of record are accepted.
 */
export async function saveValues(ctx: Ctx, cat: Catalogue, entity: string, recordId: string, values: Record<string, unknown>): Promise<void> {
  if (!cat.entityTable(entity)) throw new FieldError("That kind of record doesn't exist.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertRowAccess(tx, ctx, cat, entity, "write", recordId);
    const fields = (await tx.query("SELECT * FROM custom_field WHERE entity = $1 AND is_active", [entity])).rows as CustomField[];
    const known = new Map(fields.map((f) => [f.key, f]));
    for (const k of Object.keys(values)) if (!known.has(k)) throw new FieldError(`There is no field "${k}" on these records.`);
    for (const f of fields) {
      if (!(f.key in values)) continue;
      const v = coerce(f, values[f.key]);
      if (v === null || (f.type === "boolean" && v === false && !f.required)) {
        if (f.required) throw new FieldError(`${f.label} is required.`);
        await tx.query("DELETE FROM custom_value WHERE field_id = $1 AND record_id = $2", [f.id, recordId]);
        continue;
      }
      if (f.type === "boolean" && f.required && v === false) throw new FieldError(`${f.label} is required.`);
      await tx.query(
        `INSERT INTO custom_value (tenant_id, field_id, record_id, value, updated_by) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (tenant_id, field_id, record_id) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [ctx.tenantId, f.id, recordId, JSON.stringify(v), ctx.userId],
      );
    }
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'custom_fields.saved',$3,$4,$5)", [ctx.tenantId, ctx.userId, entity, recordId, JSON.stringify(Object.keys(values))]);
  });
}
