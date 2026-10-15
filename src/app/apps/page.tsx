import Link from "next/link";
import { catalogue } from "@modules/index";
import { requireSession, userHasGroup } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { getStates, pendingUpgrades, planInstall } from "@/platform/modules/installer";
import { ActionForm } from "./action-form";
import { disableAction, installAction, upgradeAction } from "./actions";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";

const LABEL = { installed: "Installed", disabled: "Disabled", available: "Available" } as const;
const TONE = { installed: "ok", disabled: "warn", available: "info" } as const;

export default async function AppsPage() {
  const t = await getT();
  const session = await requireSession();
  if (!(await userHasGroup(session, "base.apps_admin"))) {
    return (
      <main>
        <h1>{t("Apps")}</h1>
        <p className="badge bad msg">
          {t("You don't have permission to manage apps. Ask an administrator for the “Manage apps” permission.")}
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
      extras.set(name, plan.steps.filter((s) => s.name !== name).map((s) => t(catalogue.get(s.name)?.label ?? s.name)));
      conflicts.set(name, plan.conflicts);
    }
    return { states, extras, conflicts, upgrades };
  });

  const upgradeList = [...upgrades.values()].map((u) => `${t(catalogue.get(u.module)!.label)} ${u.from} → ${u.to}`).join(", ");
  return (
    <main>
      <h1>{t("Apps")}</h1>
      <p className="lead">{t("Switch features on or off for your company. Disabling keeps your data; uninstalling deletes it.")} {t("Starting out?")} <Link href="/apps/bundles">{t("Set up for your kind of business")}</Link></p>
      {upgrades.size > 0 && (
        <div className="note" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <span>
            {upgrades.size === 1 ? t("{n} app has an update: {list}.", { n: upgrades.size, list: upgradeList }) : t("{n} apps have an update: {list}.", { n: upgrades.size, list: upgradeList })}
          </span>
          <ActionForm action={upgradeAction} module="" label={t("Update now")} />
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
              <h3>{t(m.label)}</h3>
              <p className="muted">
                {m.application ? t("{category} · App · v{version}", { category: t(m.category), version: m.version }) : t("{category} · v{version}", { category: t(m.category), version: m.version })}
              </p>
              <p>
                <span className={`badge ${TONE[state]}`}>{m.protected ? t("Core") : t(LABEL[state])}</span>
              </p>
              {upgrades.has(name) && <p><span className="badge warn">{t("Update available")}</span></p>}
              {state !== "installed" && also.length > 0 && <p className="muted">{t("Also switches on: {apps}", { apps: also.join(", ") })}</p>}
              {(m.autoInstallWith?.length ?? 0) > 0 && <p className="muted">{t("Turns on by itself with: {apps}", { apps: m.autoInstallWith!.map((n) => t(catalogue.get(n)?.label ?? n)).join(" + ") })}</p>}
              {blocked.map((b) => (
                <p className="muted" key={b}>
                  {b}
                </p>
              ))}
              {!m.protected && (
                <div>
                  {state === "available" && !blocked.length && <ActionForm action={installAction} module={name} label={t("Install")} />}
                  {state === "disabled" && <ActionForm action={installAction} module={name} label={t("Enable")} />}
                  {state === "installed" && <ActionForm action={disableAction} module={name} label={t("Disable")} tone="ghost" />}
                  {state !== "available" && (
                    <Link className="btn ghost" href={`/apps/uninstall/${name}`}>
                      {t("Uninstall…")}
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
