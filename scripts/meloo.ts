import { catalogue } from "../modules";
import { closePools } from "../src/platform/db/pool";
import { withAdmin, withTenant } from "../src/platform/db/tx";
import {
  disableModule,
  getStates,
  installModules,
  upgradeModules,
  planInstall,
  planUninstall,
  uninstallModule,
} from "../src/platform/modules/installer";
import { setPassword } from "../src/platform/auth/session";
import { snapshotAllContracts } from "../modules/coldstorage/service";
import { assignRole, createUser, findTenantId, provisionTenant } from "../src/platform/tenants";
import { applyBundle, planBundle } from "../src/bundles/apply";
import { BUNDLES } from "../src/bundles";
import { deliverPending, envTransport } from "../src/platform/mail/outbox";

const USAGE = `meloo <command>

  tenant create <name> <slug>
  user create --tenant <slug> --email <e> --name <n> [--role <role>]   (password from MELOO_NEW_PASSWORD)
  modules list      --tenant <slug>
  modules plan      --tenant <slug> install <module...>
  modules plan      --tenant <slug> uninstall <module>
  modules install   --tenant <slug> <module...>
  modules disable   --tenant <slug> <module>
  modules uninstall --tenant <slug> <module>      (deletes the tenant's data in those modules)
  outbox list    --tenant <slug>
  outbox deliver --tenant <slug>        (send waiting mail; needs MELOO_SMTP_URL)
  bundle list
  bundle plan  --tenant <slug> <bundle>
  bundle apply --tenant <slug> --user <email> <bundle> [--demo]   (switch on a business type's apps, roles and optionally sample data)
  coldstorage snapshot --tenant <slug> [--date YYYY-MM-DD]   (daily job: save today's weight for every active contract)
  modules upgrade   --tenant <slug> | --all       (run db:migrate first; applies new permissions and menus)
`;

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const [, v] = args.splice(i, 2);
  return v;
};

const withDemo = args.includes("--demo");
if (withDemo) args.splice(args.indexOf("--demo"), 1);
const upgradeAll = args.includes("--all");
if (upgradeAll) args.splice(args.indexOf("--all"), 1);
const tenantSlug = flag("tenant");
const userFlags = { email: flag("email"), name: flag("name"), role: flag("role"), user: flag("user") }; // take the flag out before positional parsing

async function tenantId(): Promise<string> {
  const slug = tenantSlug;
  if (!slug) throw new Error("--tenant <slug> is required");
  const id = await findTenantId(slug);
  if (!id) throw new Error(`No tenant "${slug}"`);
  return id;
}

async function main() {
  const [group, cmd, ...rest] = args;
  if (group === "tenant" && cmd === "create") {
    const [name, slug] = rest;
    if (!name || !slug) throw new Error("usage: tenant create <name> <slug>");
    console.log(`Created tenant ${slug}: ${await provisionTenant(catalogue, { name, slug })}`);
    return;
  }
  if (group === "user" && cmd === "create") {
    const password = process.env.MELOO_NEW_PASSWORD;
    if (!userFlags.email || !userFlags.name) throw new Error("--email and --name are required");
    if (!password) throw new Error("Set MELOO_NEW_PASSWORD (kept out of shell history and the process list)");
    const tid = await tenantId();
    const id = await createUser(tid, { email: userFlags.email, name: userFlags.name });
    await setPassword(tid, id, password);
    if (userFlags.role) await assignRole(tid, id, userFlags.role);
    console.log(`Created user ${userFlags.email}`);
    return;
  }
  if (group === "outbox") {
    const tid = await tenantId();
    if (cmd === "list") {
      const rows = await withTenant(tid, async (tx) => (await tx.query("SELECT to_email, subject, status, attempts, body FROM outbox ORDER BY created_at DESC LIMIT 20")).rows);
      for (const r of rows) console.log(`${r.status.padEnd(8)} ${r.to_email}  ${r.subject}\n${process.env.NODE_ENV === "production" ? "" : r.body + "\n"}`);
      return;
    }
    if (cmd === "deliver") {
      const r = await deliverPending(tid, await envTransport());
      console.log(`sent ${r.sent}, failed ${r.failed}, waiting ${r.waiting}`);
      return;
    }
    return console.log(USAGE);
  }
  if (group === "bundle") {
    if (cmd === "list") {
      for (const b of BUNDLES) console.log(`${b.id.padEnd(12)} ${b.label.padEnd(26)} ${b.modules.join(", ")}`);
      return;
    }
    const [id] = rest;
    if (!id) throw new Error("usage: bundle plan|apply --tenant <slug> <bundle>");
    const tid = await tenantId();
    if (cmd === "plan") {
      const p = await planBundle(tid, id);
      console.log(`switch on: ${p.install.join(", ") || "-"}\nalready on: ${p.already.join(", ") || "-"}\nroles:     ${p.roles.join(", ")}`);
      p.conflicts.forEach((c) => console.log(`CONFLICT ${c}`));
      return;
    }
    if (cmd === "apply") {
      if (!userFlags.user) throw new Error("--user <email> is required: the person who sets the company up");
      const uid = await withTenant(tid, async (tx) => (await tx.query("SELECT id FROM app_user WHERE email = $1", [userFlags.user!.toLowerCase()])).rows[0]?.id as string | undefined);
      if (!uid) throw new Error(`No user ${userFlags.user}`);
      const r = await applyBundle(tid, id, { actorId: uid, withDemo });
      console.log(`Switched on: ${r.installed.join(", ") || "nothing new"}\nRoles: ${r.rolesSkipped ? "not given (that user may not manage roles)" : r.rolesGiven.length + " given"}\nSample data: ${r.demo}`);
      return;
    }
    return console.log(USAGE);
  }
  if (group === "modules" && cmd === "upgrade" && upgradeAll) {
    const ids = await withAdmin(async (tx) => (await tx.query("SELECT id, slug FROM tenant ORDER BY slug")).rows as { id: string; slug: string }[]);
    for (const t of ids) {
      const done = await upgradeModules(t.id, catalogue);
      console.log(`${t.slug}: ${done.length ? done.map((d) => `${d.module} ${d.from} -> ${d.to}`).join(", ") : "up to date"}`);
    }
    return;
  }
  if (group === "coldstorage" && cmd === "snapshot") {
    const tid = await tenantId();
    const day = flag("date") ?? new Date().toISOString().slice(0, 10);
    console.log(`Saved the weight for ${await snapshotAllContracts(tid, day)} contract(s) on ${day}.`);
    return;
  }
  if (group !== "modules") return console.log(USAGE);

  const tid = await tenantId();
  if (cmd === "list") {
    const states = await withTenant(tid, getStates);
    for (const name of catalogue.order) {
      const m = catalogue.get(name)!;
      console.log(`${(states.get(name) ?? "available").padEnd(10)} ${name.padEnd(14)} ${m.label}${m.application ? "  [app]" : ""}`);
    }
  } else if (cmd === "plan") {
    const [what, ...names] = rest;
    if (what === "install") {
      const plan = await withTenant(tid, (tx) => planInstall(tx, catalogue, names));
      plan.steps.forEach((s) => console.log(`${s.action.padEnd(8)} ${s.name}  (${s.reason})`));
      plan.conflicts.forEach((c) => console.log(`CONFLICT ${c}`));
    } else if (what === "uninstall") {
      const p = await withTenant(tid, (tx) => planUninstall(tx, catalogue, names[0] ?? ""));
      console.log(`remove: ${p.remove.join(", ") || "-"}`);
      p.dataImpact.forEach((d) => console.log(`  deletes ${d.rows} row(s) from ${d.table} (${d.module})`));
      p.blockers.forEach((b) => console.log(`BLOCKED ${b}`));
    } else console.log(USAGE);
  } else if (cmd === "install") {
    const plan = await installModules(tid, catalogue, rest);
    plan.steps.forEach((s) => console.log(`${s.action} ${s.name} (${s.reason})`));
  } else if (cmd === "upgrade") {
    const done = await upgradeModules(tid, catalogue);
    console.log(done.length ? done.map((d) => `${d.module} ${d.from} -> ${d.to}`).join("\n") : "Up to date.");
  } else if (cmd === "disable") {
    console.log(`Disabled: ${(await disableModule(tid, catalogue, rest[0] ?? "")).join(", ")}`);
  } else if (cmd === "uninstall") {
    console.log(`Uninstalled: ${(await uninstallModule(tid, catalogue, rest[0] ?? "")).join(", ")}`);
  } else console.log(USAGE);
}

try {
  await main();
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await closePools();
}
