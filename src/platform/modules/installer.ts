import type { Tx } from "../db/pool";
import { withTenant } from "../db/tx";
import { assertGroup } from "../security/authorize";
import type { Catalogue } from "./catalogue";
import { resolveInstall, resolveUninstall, type InstallPlan } from "./resolver";
import type { ModuleCtx, ModuleManifest } from "./types";

export type ModuleStateName = "installed" | "disabled";

export class ModuleError extends Error {
  constructor(message: string, readonly details: string[] = []) {
    super(details.length ? `${message}: ${details.join("; ")}` : message);
    this.name = "ModuleError";
  }
}

export async function getStates(tx: Tx): Promise<Map<string, ModuleStateName>> {
  const { rows } = await tx.query("SELECT module, state FROM module_state");
  return new Map(rows.map((r) => [r.module as string, r.state as ModuleStateName]));
}

const setsOf = (states: Map<string, ModuleStateName>) => ({
  active: new Set([...states].filter(([, s]) => s === "installed").map(([m]) => m)),
  disabled: new Set([...states].filter(([, s]) => s === "disabled").map(([m]) => m)),
  present: new Set(states.keys()),
});

async function lock(tx: Tx, tenantId: string): Promise<void> {
  // One install/uninstall at a time per tenant; others wait for this transaction to end.
  await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`modules:${tenantId}`]);
}

const APPS_ADMIN = "base.apps_admin";

/** When a person triggers a change, they must hold base.apps_admin, checked inside the same transaction. */
async function authorizeActor(tx: Tx, actorId: string | undefined): Promise<void> {
  if (actorId) await assertGroup(tx, actorId, APPS_ADMIN);
}

async function audit(tx: Tx, tenantId: string, actorId: string | undefined, action: string, module: string, detail: object = {}): Promise<void> {
  await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,$3,'module',$4,$5)", [
    tenantId,
    actorId ?? null,
    action,
    module,
    JSON.stringify(detail),
  ]);
}

function ctxFor(tx: Tx, tenantId: string, module: string): ModuleCtx {
  return {
    tx,
    tenantId,
    record: async (table, rowId, noupdate = false) => {
      await tx.query(
        "INSERT INTO module_data (tenant_id, module, table_name, row_id, noupdate) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
        [tenantId, module, table, rowId, noupdate],
      );
    },
  };
}

/** What would installing these modules do? No changes are made. */
export async function planInstall(tx: Tx, cat: Catalogue, requested: string[]): Promise<InstallPlan> {
  const { active, disabled } = setsOf(await getStates(tx));
  return resolveInstall(cat, active, disabled, requested);
}

export interface UninstallPreview {
  remove: string[];
  blockers: string[];
  /** Rows of the tenant that will be deleted if data is removed. */
  dataImpact: { module: string; table: string; rows: number }[];
  /** Ledger tables that hold rows and therefore cannot be deleted. Disable the module instead. */
  keptRecords: { module: string; table: string; rows: number }[];
}

export async function planUninstall(tx: Tx, cat: Catalogue, name: string): Promise<UninstallPreview> {
  const { present } = setsOf(await getStates(tx));
  const plan = resolveUninstall(cat, present, name);
  const dataImpact: UninstallPreview["dataImpact"] = [];
  const keptRecords: UninstallPreview["keptRecords"] = [];
  for (const m of plan.remove) {
    for (const table of cat.get(m)!.appendOnlyTables ?? []) {
      const r = await tx.query(`SELECT count(*)::int AS n FROM "${table}"`);
      if (r.rows[0].n > 0) keptRecords.push({ module: m, table, rows: r.rows[0].n });
    }
    for (const table of cat.get(m)!.ownedTables ?? []) {
      const r = await tx.query(`SELECT count(*)::int AS n FROM "${table}"`);
      dataImpact.push({ module: m, table, rows: r.rows[0].n });
    }
  }
  return { ...plan, dataImpact, keptRecords };
}

/**
 * Make the database match what the manifest declares (groups, access rules, record rules, menus, default roles)
 * for this tenant. Used for a fresh install and for upgrades: it inserts what is new, updates what changed and
 * removes what the manifest no longer declares. Role ids and group ids stay stable, so people keep their roles.
 */
async function reconcile(tx: Tx, tenantId: string, m: ModuleManifest): Promise<void> {
  const keys = (m.groups ?? []).map((g) => g.key);
  for (const g of m.groups ?? []) {
    await tx.query(
      `INSERT INTO perm_group (tenant_id, module, key, label, scopable) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (tenant_id, key) DO UPDATE SET label = EXCLUDED.label, scopable = EXCLUDED.scopable`,
      [tenantId, m.name, g.key, g.label, !!g.scopable],
    );
  }
  await tx.query("DELETE FROM perm_group WHERE module = $1 AND NOT (key = ANY($2::text[]))", [m.name, keys]);

  const ids = new Map<string, string>();
  for (const r of (await tx.query("SELECT id, key FROM perm_group")).rows) ids.set(r.key, r.id);
  const gid = (key: string): string => {
    const id = ids.get(key);
    if (!id) throw new ModuleError(`Group "${key}" is not registered`);
    return id;
  };

  await tx.query("DELETE FROM perm_group_implies WHERE group_id IN (SELECT id FROM perm_group WHERE module = $1)", [m.name]);
  for (const g of m.groups ?? []) {
    for (const implied of g.implies ?? []) {
      await tx.query("INSERT INTO perm_group_implies (tenant_id, group_id, implied_group_id) VALUES ($1,$2,$3)", [tenantId, gid(g.key), gid(implied)]);
    }
  }

  await tx.query("DELETE FROM acl WHERE module = $1", [m.name]);
  for (const a of m.acl ?? []) {
    await tx.query(
      `INSERT INTO acl (tenant_id, module, group_id, entity, can_read, can_write, can_create, can_delete, actions)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [tenantId, m.name, gid(a.group), a.entity, !!a.read, !!a.write, !!a.create, !!a.delete, a.actions ?? []],
    );
  }

  await tx.query("DELETE FROM record_rule WHERE module = $1", [m.name]);
  for (const r of m.rules ?? []) {
    await tx.query(
      "INSERT INTO record_rule (tenant_id, module, entity, name, group_id, predicate, applies_to) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [tenantId, m.name, r.entity, r.name, r.group ? gid(r.group) : null, JSON.stringify(r.predicate), r.appliesTo ?? ["read", "write", "delete"]],
    );
  }

  await tx.query("DELETE FROM menu WHERE module = $1", [m.name]);
  for (const x of m.menus ?? []) {
    await tx.query(
      "INSERT INTO menu (tenant_id, module, key, parent_key, label, route, group_keys, sequence) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [tenantId, m.name, x.key, x.parent ?? null, x.label, x.route ?? null, x.groups ?? [], x.sequence ?? 10],
    );
  }

  const roleNames = (m.roles ?? []).map((r) => r.name);
  await tx.query("DELETE FROM role WHERE module = $1 AND NOT (name = ANY($2::text[]))", [m.name, roleNames]);
  for (const role of m.roles ?? []) {
    const r = await tx.query(
      `INSERT INTO role (tenant_id, module, name) VALUES ($1,$2,$3)
       ON CONFLICT (tenant_id, name) DO UPDATE SET module = EXCLUDED.module WHERE role.module = EXCLUDED.module
       RETURNING id`,
      [tenantId, m.name, role.name],
    );
    if (!r.rowCount) throw new ModuleError(`A role named "${role.name}" already exists; rename it before installing ${m.label}`);
    await tx.query("DELETE FROM role_group WHERE role_id = $1", [r.rows[0].id]);
    for (const g of role.groups) {
      await tx.query("INSERT INTO role_group (tenant_id, role_id, group_id) VALUES ($1,$2,$3)", [tenantId, r.rows[0].id, gid(g)]);
    }
  }
}

async function installOne(tx: Tx, tenantId: string, m: ModuleManifest): Promise<void> {
  await reconcile(tx, tenantId, m);
  await m.install?.(ctxFor(tx, tenantId, m.name));
  await tx.query("INSERT INTO module_state (tenant_id, module, version, state) VALUES ($1,$2,$3,'installed')", [tenantId, m.name, m.version]);
}

/** Install (or re-enable) modules together with their dependencies and glue modules, all-or-nothing. */
export async function installModules(tenantId: string, cat: Catalogue, requested: string[], actorId?: string): Promise<InstallPlan> {
  return withTenant(tenantId, async (tx) => {
    await authorizeActor(tx, actorId);
    await lock(tx, tenantId);
    const plan = await planInstall(tx, cat, requested);
    if (plan.conflicts.length) throw new ModuleError("Cannot install", plan.conflicts);
    for (const step of plan.steps) {
      const m = cat.get(step.name)!;
      if (step.action === "install") await installOne(tx, tenantId, m);
      else await tx.query("UPDATE module_state SET state='installed', updated_at=now() WHERE module=$1", [step.name]);
      await audit(tx, tenantId, actorId, step.action === "install" ? "module.install" : "module.enable", step.name, { reason: step.reason });
    }
    return plan;
  });
}

/** Hide a module and everything that depends on it. All data and ledger history stay. Reversible. */
export async function disableModule(tenantId: string, cat: Catalogue, name: string, actorId?: string): Promise<string[]> {
  return withTenant(tenantId, async (tx) => {
    await authorizeActor(tx, actorId);
    await lock(tx, tenantId);
    const { active } = setsOf(await getStates(tx));
    const plan = resolveUninstall(cat, active, name);
    if (plan.blockers.length) throw new ModuleError("Cannot disable", plan.blockers);
    for (const n of plan.remove) {
      await tx.query("UPDATE module_state SET state='disabled', updated_at=now() WHERE module=$1", [n]);
      await audit(tx, tenantId, actorId, "module.disable", n);
    }
    return plan.remove;
  });
}

/** Remove a module, everything that depends on it, and (when allowed) the tenant's data in them. */
export async function uninstallModule(tenantId: string, cat: Catalogue, name: string, actorId?: string): Promise<string[]> {
  return withTenant(tenantId, async (tx) => {
    await authorizeActor(tx, actorId);
    await lock(tx, tenantId);
    const { present } = setsOf(await getStates(tx));
    const plan = resolveUninstall(cat, present, name);
    if (plan.blockers.length) throw new ModuleError("Cannot uninstall", plan.blockers);

    const refusals: string[] = [];
    for (const n of plan.remove) {
      for (const table of cat.get(n)!.appendOnlyTables ?? []) {
        const r = await tx.query(`SELECT 1 FROM "${table}" LIMIT 1`);
        if (r.rowCount) refusals.push(`${n}: ${table} holds records that are part of your history and can't be deleted`);
      }
      const msg = await cat.get(n)!.dataGuard?.(ctxFor(tx, tenantId, n));
      if (msg) refusals.push(`${n}: ${msg}`);
    }
    if (refusals.length) throw new ModuleError("Data cannot be deleted; disable the module instead", refusals);

    for (const n of plan.remove) {
      const m = cat.get(n)!;
      await m.uninstall?.(ctxFor(tx, tenantId, n));
      for (const table of m.ownedTables ?? []) await tx.query(`DELETE FROM "${table}"`);
      const seeded = await tx.query("SELECT table_name, row_id FROM module_data WHERE module = $1", [n]);
      for (const r of seeded.rows) await tx.query(`DELETE FROM "${r.table_name}" WHERE id = $1`, [r.row_id]);
      await tx.query("DELETE FROM module_data WHERE module = $1", [n]);
      for (const t of ["menu", "record_rule", "acl", "role"]) await tx.query(`DELETE FROM ${t} WHERE module = $1`, [n]);
      await tx.query("DELETE FROM perm_group WHERE module = $1", [n]); // implies and role links cascade
      await tx.query("DELETE FROM module_state WHERE module = $1", [n]);
      await audit(tx, tenantId, actorId, "module.uninstall", n);
    }
    return plan.remove;
  });
}

export interface PendingUpgrade {
  module: string;
  from: string;
  to: string;
}

/** Modules whose installed version differs from the version shipped in this build. */
export async function pendingUpgrades(tx: Tx, cat: Catalogue): Promise<PendingUpgrade[]> {
  const { rows } = await tx.query("SELECT module, version FROM module_state");
  const have = new Map(rows.map((r) => [r.module as string, r.version as string]));
  return cat.order
    .filter((n) => have.has(n) && have.get(n) !== cat.get(n)!.version)
    .map((n) => ({ module: n, from: have.get(n)!, to: cat.get(n)!.version }));
}

/**
 * Bring this tenant's installed modules up to the versions in the build: reconcile permissions and menus,
 * run each module's `upgrade` hook, record the new version. Run `npm run db:migrate` first for schema changes.
 */
export async function upgradeModules(tenantId: string, cat: Catalogue, actorId?: string): Promise<PendingUpgrade[]> {
  return withTenant(tenantId, async (tx) => {
    await authorizeActor(tx, actorId);
    await lock(tx, tenantId);
    const pending = await pendingUpgrades(tx, cat);
    for (const p of pending) {
      const m = cat.get(p.module)!;
      await reconcile(tx, tenantId, m);
      await m.upgrade?.(ctxFor(tx, tenantId, m.name), p.from);
      await tx.query("UPDATE module_state SET version = $2, updated_at = now() WHERE module = $1", [p.module, p.to]);
      await audit(tx, tenantId, actorId, "module.upgrade", p.module, { from: p.from, to: p.to });
    }
    return pending;
  });
}
