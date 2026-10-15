import { catalogue } from "../../modules";
import { withTenant } from "@/platform/db/tx";
import { UserError } from "@/platform/errors";
import { assignRole } from "@/platform/tenants";
import { hasGroup } from "@/platform/security/authorize";
import { getStates, installModules, planInstall } from "@/platform/modules/installer";
import { resolveInstall } from "@/platform/modules/resolver";
import { getBundle } from "./index";

export interface BundlePlan {
  bundleId: string;
  /** Apps this would switch on (dependencies and glue included), by label. */
  install: string[];
  /** The apps the person will see (glue between apps is switched on quietly, so it is left out). */
  apps: string[];
  /** Apps already on. */
  already: string[];
  conflicts: string[];
  roles: string[];
  applied: { with_demo: boolean } | null;
}

export async function planBundle(tenantId: string, bundleId: string): Promise<BundlePlan> {
  const b = getBundle(bundleId);
  if (!b) throw new UserError("That business type doesn't exist.");
  return withTenant(tenantId, async (tx) => {
    const states = await getStates(tx);
    const plan = await planInstall(tx, catalogue, b.modules);
    const label = (n: string) => catalogue.get(n)?.label ?? n;
    const wanted = new Set(plan.steps.map((s) => s.name));
    const applied = (await tx.query("SELECT with_demo FROM applied_bundle WHERE bundle = $1", [bundleId])).rows[0] ?? null;
    return {
      bundleId,
      // Everything the bundle comprises, whatever is already on.
      apps: resolveInstall(catalogue, new Set(["base"]), new Set(), b.modules).steps.filter((s) => catalogue.get(s.name)?.application).map((s) => label(s.name)),
      install: plan.steps.filter((s) => states.get(s.name) !== "installed").map((s) => label(s.name)),
      already: [...wanted].filter((n) => states.get(n) === "installed").map(label),
      conflicts: plan.conflicts,
      roles: b.roles,
      applied,
    };
  });
}

export interface BundleResult { installed: string[]; rolesGiven: string[]; rolesSkipped: boolean; demo: "ran" | "skipped" | "already"; }

/**
 * Set a company up for a business type: switch on its apps, give the person setting up the roles to use them, and
 * optionally fill in sample data. The sample data runs as that person, so it passes the same permission checks as anyone.
 * Switching on apps needs the "manage apps" permission; roles are only given to someone who may manage roles.
 */
export async function applyBundle(tenantId: string, bundleId: string, opts: { actorId: string; withDemo?: boolean }): Promise<BundleResult> {
  const b = getBundle(bundleId);
  if (!b) throw new UserError("That business type doesn't exist.");
  const plan = await installModules(tenantId, catalogue, b.modules, opts.actorId);
  const installed = plan.steps.filter((s) => s.action === "install").map((s) => catalogue.get(s.name)?.label ?? s.name);

  const mayGiveRoles = await withTenant(tenantId, (tx) => hasGroup(tx, opts.actorId, "base.security_admin"));
  const rolesGiven: string[] = [];
  if (mayGiveRoles) {
    for (const r of b.roles) {
      await assignRole(tenantId, opts.actorId, r);
      rolesGiven.push(r);
    }
  }

  const previous = await withTenant(tenantId, async (tx) => (await tx.query("SELECT with_demo FROM applied_bundle WHERE bundle = $1", [bundleId])).rows[0] as { with_demo: boolean } | undefined);
  let demo: BundleResult["demo"] = "skipped";
  if (opts.withDemo) {
    if (previous?.with_demo) demo = "already";
    else if (!b.demo) demo = "skipped";
    else {
      if (!mayGiveRoles) throw new UserError("Sample data needs the roles that come with this setup. Ask a security administrator to run it.");
      try {
        await b.demo({ tenantId, userId: opts.actorId });
      } catch (err) {
        // The apps and roles are in; record that, and say plainly that the sample data stopped.
        await record(tenantId, bundleId, opts.actorId, false);
        const msg = err instanceof Error ? err.message : "unknown problem";
        throw new UserError(`The apps are set up, but the sample data stopped part-way: ${msg}`);
      }
      demo = "ran";
    }
  }
  await record(tenantId, bundleId, opts.actorId, demo === "ran" || previous?.with_demo === true);
  return { installed, rolesGiven, rolesSkipped: !mayGiveRoles, demo };
}

async function record(tenantId: string, bundleId: string, actorId: string, withDemo: boolean): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      `INSERT INTO applied_bundle (tenant_id, bundle, with_demo, applied_by) VALUES ($1,$2,$3,$4)
       ON CONFLICT (tenant_id, bundle) DO UPDATE SET with_demo = applied_bundle.with_demo OR EXCLUDED.with_demo, applied_at = now()`,
      [tenantId, bundleId, withDemo, actorId],
    ),
  );
}

export async function appliedBundles(tenantId: string): Promise<{ bundle: string; with_demo: boolean }[]> {
  return withTenant(tenantId, async (tx) => (await tx.query("SELECT bundle, with_demo FROM applied_bundle ORDER BY applied_at")).rows);
}
