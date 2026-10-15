import Link from "next/link";
import { catalogue } from "@modules/index";
import { requireSession, userHasGroup } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { getStates, pendingUpgrades, planInstall } from "@/platform/modules/installer";
import { ActionForm } from "./action-form";
import { disableAction, installAction, upgradeAction } from "./actions";

export const dynamic = "force-dynamic";

const LABEL = { installed: "Installed", disabled: "Disabled", available: "Available" } as const;
const TONE = { installed: "ok", disabled: "warn", available: "info" } as const;

export default async function AppsPage() {
  const session = await requireSession();
  if (!(await userHasGroup(session, "base.apps_admin"))) {
    return (
      <main>
        <h1>Apps</h1>
        <p className="badge bad msg">
          You don&apos;t have permission to manage apps. Ask an administrator for the &ldquo;Manage apps&rdquo; permission.
        </p>
      </main>
    );
  }

  // What would each "Install" do? Shown on the card before anyone clicks.
  const { states, extras, conflicts, upgrades } = await withTenant(session.tenantId, async (tx) => {
    const states = await getStates(tx);
    const upgrades = new Map((await pendingUpgrades(tx, catalogue)).map((u) => [u.module, u]));
    const extras = new Map<string, string[]>();
    const conflicts = new Map<string, string[]>();
    for (const name of catalogue.order) {
      if (states.get(name) === "installed") continue;
      const plan = await planInstall(tx, catalogue, [name]);
      extras.set(name, plan.steps.filter((s) => s.name !== name).map((s) => catalogue.get(s.name)?.label ?? s.name));
      conflicts.set(name, plan.conflicts);
    }
    return { states, extras, conflicts, upgrades };
  });

  return (
    <main>
      <h1>Apps</h1>
      <p className="lead">Switch features on or off for your company. Disabling keeps your data; uninstalling deletes it. Starting out? <Link href="/apps/bundles">Set up for your kind of business</Link> in one go.</p>
      {upgrades.size > 0 && (
        <div className="note" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <span>
            {upgrades.size} {upgrades.size === 1 ? "app has" : "apps have"} an update: {[...upgrades.values()].map((u) => `${catalogue.get(u.module)!.label} ${u.from} → ${u.to}`).join(", ")}.
          </span>
          <ActionForm action={upgradeAction} module="" label="Update now" />
        </div>
      )}
      <div className="grid" style={{ marginTop: 24 }}>
        {catalogue.order.map((name) => {
          const m = catalogue.get(name)!;
          const state = (states.get(name) ?? "available") as keyof typeof LABEL;
          const also = extras.get(name) ?? [];
          const blocked = conflicts.get(name) ?? [];
          return (
            <section className="card" key={name}>
              <h3>{m.label}</h3>
              <p className="muted">
                {m.category}
                {m.application ? " · App" : ""} · v{m.version}
              </p>
              <p>
                <span className={`badge ${TONE[state]}`}>{m.protected ? "Core" : LABEL[state]}</span>
              </p>
              {upgrades.has(name) && <p><span className="badge warn">Update available</span></p>}
              {state !== "installed" && also.length > 0 && <p className="muted">Also switches on: {also.join(", ")}</p>}
              {(m.autoInstallWith?.length ?? 0) > 0 && <p className="muted">Turns on by itself with: {m.autoInstallWith!.join(" + ")}</p>}
              {blocked.map((b) => (
                <p className="muted" key={b}>
                  {b}
                </p>
              ))}
              {!m.protected && (
                <div>
                  {state === "available" && !blocked.length && <ActionForm action={installAction} module={name} label="Install" />}
                  {state === "disabled" && <ActionForm action={installAction} module={name} label="Enable" />}
                  {state === "installed" && <ActionForm action={disableAction} module={name} label="Disable" tone="ghost" />}
                  {state !== "available" && (
                    <Link className="btn ghost" href={`/apps/uninstall/${name}`}>
                      Uninstall…
                    </Link>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </main>
  );
}
