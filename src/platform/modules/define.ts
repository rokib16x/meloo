import { z } from "zod";
import type { ModuleManifest } from "./types";

const ident = z.string().regex(/^[a-z][a-z0-9_]*$/, "lower_snake_case");
const dotted = z.string().regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/, "module.name");
const cond = z.object({
  field: ident,
  op: z.enum(["eq", "neq", "in", "is_null"]),
  value: z.unknown().optional(),
});

const schema = z.object({
  name: ident,
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  label: z.string().min(1),
  category: z.string().min(1),
  application: z.boolean().optional(),
  protected: z.boolean().optional(),
  depends: z.array(ident).optional(),
  autoInstallWith: z.array(ident).optional(),
  excludes: z.array(ident).optional(),
  groups: z.array(z.object({ key: dotted, label: z.string(), implies: z.array(dotted).optional(), scopable: z.boolean().optional() })).optional(),
  acl: z
    .array(
      z.object({
        group: dotted,
        entity: dotted,
        read: z.boolean().optional(),
        write: z.boolean().optional(),
        create: z.boolean().optional(),
        delete: z.boolean().optional(),
        actions: z.array(ident).optional(),
      }),
    )
    .optional(),
  rules: z
    .array(
      z.object({
        name: z.string(),
        entity: dotted,
        group: dotted.optional(),
        predicate: z.object({ all: z.array(cond) }),
        appliesTo: z.array(z.enum(["read", "write", "delete"])).optional(),
      }),
    )
    .optional(),
  menus: z
    .array(
      z.object({
        key: dotted,
        label: z.string(),
        parent: dotted.optional(),
        route: z.string().optional(),
        groups: z.array(dotted).optional(),
        sequence: z.number().int().optional(),
      }),
    )
    .optional(),
  roles: z.array(z.object({ name: z.string(), groups: z.array(dotted) })).optional(),
  entities: z.record(dotted, z.object({ table: ident, outletColumn: ident.optional(), shared: z.boolean().optional() })).optional(),
  ownedTables: z.array(ident).optional(),
  appendOnlyTables: z.array(ident).optional(),
});

/** Validate a manifest at load time and enforce that a module only defines names in its own namespace. */
export function defineModule(m: ModuleManifest): Readonly<ModuleManifest> {
  const parsed = schema.safeParse(m);
  if (!parsed.success) {
    throw new Error(`Invalid manifest "${m.name}": ${z.prettifyError(parsed.error)}`);
  }
  const own = (key: string) => key.startsWith(`${m.name}.`);
  const bad = [
    ...(m.groups ?? []).map((g) => g.key),
    ...(m.menus ?? []).map((x) => x.key),
    ...Object.keys(m.entities ?? {}),
    ...(m.acl ?? []).map((a) => a.entity),
    ...(m.rules ?? []).map((r) => r.entity),
  ].filter((k) => !own(k));
  if (bad.length) throw new Error(`Module "${m.name}" defines names outside its namespace: ${bad.join(", ")}`);
  return Object.freeze(m);
}
