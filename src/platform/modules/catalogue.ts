import type { ModuleManifest } from "./types";

export interface Catalogue {
  readonly modules: ReadonlyMap<string, ModuleManifest>;
  /** Dependency order: a module always comes after everything it depends on. */
  readonly order: readonly string[];
  get(name: string): ModuleManifest | undefined;
  entityModule(entity: string): string | undefined;
  entityTable(entity: string): string | undefined;
  entityOutletColumn(entity: string): string | undefined;
}

/** Validate the whole set of manifests and compute dependency order. Throws on any inconsistency. */
export function buildCatalogue(list: readonly ModuleManifest[]): Catalogue {
  const modules = new Map<string, ModuleManifest>();
  for (const m of list) {
    if (modules.has(m.name)) throw new Error(`Duplicate module "${m.name}"`);
    modules.set(m.name, m);
  }

  for (const m of list) {
    for (const field of ["depends", "autoInstallWith", "excludes"] as const) {
      for (const ref of m[field] ?? []) {
        if (!modules.has(ref)) throw new Error(`Module "${m.name}" ${field} unknown module "${ref}"`);
      }
    }
  }

  // Kahn's algorithm, stable in input order; leftover nodes mean a cycle.
  const order: string[] = [];
  const remaining = new Set(list.map((m) => m.name));
  while (remaining.size) {
    const ready = [...remaining].filter((n) => (modules.get(n)!.depends ?? []).every((d) => !remaining.has(d)));
    if (!ready.length) throw new Error(`Dependency cycle among: ${[...remaining].join(", ")}`);
    for (const n of ready) {
      order.push(n);
      remaining.delete(n);
    }
  }

  const entities = new Map<string, { module: string; table: string; outletColumn?: string }>();
  for (const m of list) {
    for (const [entity, def] of Object.entries(m.entities ?? {})) {
      if (entities.has(entity)) throw new Error(`Entity "${entity}" defined twice`);
      entities.set(entity, { module: m.name, table: def.table, outletColumn: def.outletColumn });
    }
  }

  // Every group a module mentions must be its own or come from something it (transitively) depends on.
  const deps = (name: string, seen = new Set<string>()): Set<string> => {
    for (const d of modules.get(name)!.depends ?? []) if (!seen.has(d)) (seen.add(d), deps(d, seen));
    return seen;
  };
  for (const m of list) {
    const visible = new Set<string>([m.name, ...deps(m.name)]);
    const known = new Set<string>();
    for (const v of visible) for (const g of modules.get(v)!.groups ?? []) known.add(g.key);
    const mentioned = [
      ...(m.groups ?? []).flatMap((g) => g.implies ?? []),
      ...(m.acl ?? []).map((a) => a.group),
      ...(m.rules ?? []).flatMap((r) => (r.group ? [r.group] : [])),
      ...(m.menus ?? []).flatMap((x) => x.groups ?? []),
      ...(m.roles ?? []).flatMap((r) => r.groups),
    ];
    for (const g of mentioned) {
      if (!known.has(g)) throw new Error(`Module "${m.name}" references group "${g}" it cannot see (add the module to depends)`);
    }
    for (const a of [...(m.acl ?? []), ...(m.rules ?? [])]) {
      if (!entities.has(a.entity)) throw new Error(`Module "${m.name}" references unknown entity "${a.entity}"`);
    }
  }

  // A group that can be given for one outlet may only open entities the platform can filter by outlet.
  const scopable = new Set(list.flatMap((m) => (m.groups ?? []).filter((g) => g.scopable).map((g) => g.key)));
  for (const m of list) {
    for (const a of m.acl ?? []) {
      const def = [...modules.values()].map((x) => x.entities?.[a.entity]).find(Boolean);
      if (scopable.has(a.group) && !def?.outletColumn && !def?.shared) {
        throw new Error(`Group "${a.group}" is scopable, but entity "${a.entity}" has no outletColumn (or shared: true), so outlet scoping could not be enforced`);
      }
    }
  }

  return {
    modules,
    order,
    get: (name) => modules.get(name),
    entityModule: (e) => entities.get(e)?.module,
    entityTable: (e) => entities.get(e)?.table,
    entityOutletColumn: (e) => entities.get(e)?.outletColumn,
  };
}
