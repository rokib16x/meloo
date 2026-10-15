import type { Catalogue } from "./catalogue";

export interface InstallStep {
  name: string;
  action: "install" | "enable";
  reason: "requested" | "dependency" | "glue";
}
export interface InstallPlan {
  steps: InstallStep[];
  conflicts: string[];
}
export interface UninstallPlan {
  /** Modules to remove, dependents first. */
  remove: string[];
  blockers: string[];
}

/**
 * Work out what installing `requested` really means: dependencies first, then glue modules whose
 * triggers are all present. Pure function; the database is not touched.
 */
export function resolveInstall(
  cat: Catalogue,
  active: ReadonlySet<string>,
  disabled: ReadonlySet<string>,
  requested: readonly string[],
): InstallPlan {
  const conflicts: string[] = [];
  const selected = new Map<string, InstallStep["reason"]>();

  const add = (name: string, reason: InstallStep["reason"]): void => {
    const m = cat.get(name);
    if (!m) {
      conflicts.push(`Unknown module "${name}"`);
      return;
    }
    if (active.has(name) || selected.has(name)) return;
    selected.set(name, reason);
    for (const d of m.depends ?? []) add(d, "dependency");
  };
  for (const r of requested) add(r, "requested");

  for (let changed = true; changed; ) {
    changed = false;
    for (const name of cat.order) {
      const m = cat.get(name)!;
      const triggers = m.autoInstallWith ?? [];
      if (!triggers.length || active.has(name) || selected.has(name)) continue;
      if (triggers.every((t) => active.has(t) || selected.has(t))) {
        add(name, "glue");
        changed = true;
      }
    }
  }

  const present = (n: string) => active.has(n) || selected.has(n);
  for (const name of selected.keys()) {
    for (const ex of cat.get(name)!.excludes ?? []) {
      if (present(ex)) conflicts.push(`"${name}" cannot be installed together with "${ex}"`);
    }
    for (const other of cat.order) {
      if (present(other) && (cat.get(other)!.excludes ?? []).includes(name)) {
        conflicts.push(`"${name}" cannot be installed together with "${other}"`);
      }
    }
  }

  const steps = cat.order
    .filter((n) => selected.has(n))
    .map((name): InstallStep => ({ name, action: disabled.has(name) ? "enable" : "install", reason: selected.get(name)! }));
  return { steps, conflicts: [...new Set(conflicts)] };
}

/** Everything that must go when `name` is removed: itself plus all modules that depend on it. */
export function resolveUninstall(cat: Catalogue, present: ReadonlySet<string>, name: string): UninstallPlan {
  const blockers: string[] = [];
  const m = cat.get(name);
  if (!m) return { remove: [], blockers: [`Unknown module "${name}"`] };
  if (!present.has(name)) return { remove: [], blockers: [`"${name}" is not installed`] };

  const doomed = new Set([name]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const n of cat.order) {
      if (doomed.has(n) || !present.has(n)) continue;
      if ((cat.get(n)!.depends ?? []).some((d) => doomed.has(d))) {
        doomed.add(n);
        grew = true;
      }
    }
  }
  for (const n of doomed) {
    if (cat.get(n)!.protected) blockers.push(`"${n}" is a core module and cannot be removed`);
  }
  return { remove: [...cat.order].reverse().filter((n) => doomed.has(n)), blockers };
}
