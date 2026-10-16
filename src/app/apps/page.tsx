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

export default async function AppsPage({ searchParams }: { searchParams: Promise<{ q?: string; cat?: string; state?: string; kind?: string }> }) {
  const sp = await searchParams;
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

  // Search and filters: by name, by area, by whether it is on, and apps only (the glue modules between apps are hidden by default in the list that follows).
  const q = (sp.q ?? "").trim().toLowerCase();
  const categories = [...new Set(catalogue.order.map((n) => catalogue.get(n)!.category))].sort();
  const stateFilter = (["installed", "available", "disabled"] as const).find((x) => x === sp.state);
  const apps = sp.kind !== "all";
  const shown = catalogue.order.filter((name) => {
    const m = catalogue.get(name)!;
    const st = states.get(name) ?? "available";
    if (apps && !m.application && st !== "installed") return false;
    if (apps && !m.application && !q) return false;
    if (sp.cat && m.category !== sp.cat) return false;
    if (stateFilter && st !== stateFilter) return false;
    if (q && !`${t(m.label)} ${m.label} ${name} ${m.category}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const link = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const next = { q: sp.q, cat: sp.cat, state: sp.state, kind: sp.kind, ...patch };
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    const qs = p.toString();
    return qs ? `/apps?${qs}` : "/apps";
  };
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
      <form action="/apps" className="toolbar" style={{ marginTop: 16 }} role="search">
        <input name="q" defaultValue={sp.q ?? ""} placeholder={t("Search apps")} aria-label={t("Search apps")} />
        {sp.cat && <input type="hidden" name="cat" value={sp.cat} />}{sp.state && <input type="hidden" name="state" value={sp.state} />}{sp.kind && <input type="hidden" name="kind" value={sp.kind} />}
        <button className="btn ghost" type="submit">{t("Search")}</button>
      </form>
      <p className="toolbar">
        <Link href={link({ state: undefined })} className={`chip${stateFilter ? "" : " on"}`}>{t("All")}</Link>
        <Link href={link({ state: "installed" })} className={`chip${stateFilter === "installed" ? " on" : ""}`}>{t("Installed")}</Link>
        <Link href={link({ state: "available" })} className={`chip${stateFilter === "available" ? " on" : ""}`}>{t("Available")}</Link>
        <Link href={link({ kind: apps ? "all" : undefined })} className={`chip${apps ? "" : " on"}`}>{t("Show supporting modules")}</Link>
      </p>
      <p className="toolbar">
        <Link href={link({ cat: undefined })} className={`chip${sp.cat ? "" : " on"}`}>{t("Every area")}</Link>
        {categories.map((c) => <Link key={c} href={link({ cat: c })} className={`chip${sp.cat === c ? " on" : ""}`}>{t(c)}</Link>)}
      </p>
      <div className="grid" style={{ marginTop: 12 }}>
        {shown.length === 0 && <p className="muted">{t("No apps match.")}</p>}
        {shown.map((name) => {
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
