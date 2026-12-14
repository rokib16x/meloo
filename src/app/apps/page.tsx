import Link from "next/link";
import { catalogue } from "@modules/index";
import { requireSession, userHasGroup } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { getStates, pendingUpgrades, planInstall } from "@/platform/modules/installer";
import { AppIcon } from "../ui/icons";
import { iconFor } from "../signup/apps";
import { ActionForm } from "./action-form";
import { APP_SUMMARY } from "./summaries";
import { disableAction, installAction, upgradeAction } from "./actions";
import { getT } from "@/i18n/server";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

const LABEL = { installed: "Installed", disabled: "Disabled", available: "Available" } as const;
const TONE = { installed: "ok", disabled: "warn", available: "info" } as const;

export default async function AppsPage({ searchParams }: { searchParams: Promise<{ q?: string; cat?: string; state?: string; kind?: string; view?: string }> }) {
  const sp = await searchParams;
  const t = await getT();
  const session = await requireSession();
  if (!(await userHasGroup(session, "base.apps_admin"))) {
    return (
      <main>
        <ControlPanel crumbs={[{ label: t("Apps") }]} />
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
  const list = sp.view === "list";
  const stateOf = (name: string) => (states.get(name) ?? "available") as keyof typeof LABEL;
  const listed = (name: string) => {
    const m = catalogue.get(name)!;
    if (apps && !m.application && stateOf(name) !== "installed") return false;
    if (apps && !m.application && !q) return false;
    if (q && !`${t(m.label)} ${m.label} ${name} ${m.category}`.toLowerCase().includes(q)) return false;
    return true;
  };
  const inArea = (name: string) => !sp.cat || catalogue.get(name)!.category === sp.cat;
  const inState = (name: string) => !stateFilter || stateOf(name) === stateFilter;
  const base = catalogue.order.filter(listed);
  const shown = base.filter((n) => inArea(n) && inState(n));
  const stateCount = (st?: string) => base.filter((n) => inArea(n) && (!st || stateOf(n) === st)).length;
  const areaCount = (c?: string) => base.filter((n) => inState(n) && (!c || catalogue.get(n)!.category === c)).length;
  const link = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const next = { q: sp.q, cat: sp.cat, state: sp.state, kind: sp.kind, view: sp.view, ...patch };
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    const qs = p.toString();
    return qs ? `/apps?${qs}` : "/apps";
  };
  const upgradeList = [...upgrades.values()].map((u) => `${t(catalogue.get(u.module)!.label)} ${u.from} → ${u.to}`).join(", ");

  /** The buttons for one app: the main one, and the rest behind the ⋮ menu. */
  const actionsFor = (name: string) => {
    const m = catalogue.get(name)!;
    const state = stateOf(name);
    const blocked = conflicts.get(name) ?? [];
    const route = m.menus?.find((x) => x.route)?.route;
    return (
      <div className="app-actions">
        {state === "installed" && route && <Link className="btn small" href={route}>{t("Open")}</Link>}
        {state === "available" && !blocked.length && !m.protected && <ActionForm action={installAction} module={name} label={t("Install")} />}
        {state === "disabled" && !m.protected && <ActionForm action={installAction} module={name} label={t("Enable")} />}
        {!m.protected && state !== "available" && (
          <details className="kebab">
            <summary aria-label={t("More")}>⋮</summary>
            <div className="kebab-menu">
              {state === "installed" && <ActionForm action={disableAction} module={name} label={t("Disable")} tone="ghost" />}
              <Link className="danger" href={`/apps/uninstall/${name}`}>{t("Uninstall…")}</Link>
            </div>
          </details>
        )}
      </div>
    );
  };
  const notes = (name: string) => {
    const m = catalogue.get(name)!;
    const also = extras.get(name) ?? [];
    return (
      <>
        {stateOf(name) !== "installed" && also.length > 0 && <p className="muted app-note">{t("Also switches on: {apps}", { apps: also.join(", ") })}</p>}
        {(m.autoInstallWith?.length ?? 0) > 0 && <p className="muted app-note">{t("Turns on by itself with: {apps}", { apps: m.autoInstallWith!.map((n) => t(catalogue.get(n)?.label ?? n)).join(" + ") })}</p>}
        {(conflicts.get(name) ?? []).map((b) => <p className="muted app-note" key={b}>{b}</p>)}
      </>
    );
  };
  const badge = (name: string) => {
    const m = catalogue.get(name)!;
    const state = stateOf(name);
    return (
      <>
        {state !== "available" && <span className={`badge ${TONE[state]}`}>{m.protected ? t("Core") : t(LABEL[state])}</span>}
        {upgrades.has(name) && <span className="badge warn">{t("Update available")}</span>}
      </>
    );
  };
  const summary = (name: string) => { const x = APP_SUMMARY[name]; return x ? t(x) : t("{category} · v{version}", { category: t(catalogue.get(name)!.category), version: catalogue.get(name)!.version }); };

  return (
    <main className="apps-page">
      <div className="cpanel">
        <div className="cp-left"><nav className="cp-crumbs"><h1>{t("Apps")}</h1></nav></div>
        <div className="cp-mid">
          <form action="/apps" className="sbar-field" role="search">
            {sp.state && <input type="hidden" name="state" value={sp.state} />}
            {sp.cat && <input type="hidden" name="cat" value={sp.cat} />}
            {sp.kind && <input type="hidden" name="kind" value={sp.kind} />}
            {sp.view && <input type="hidden" name="view" value={sp.view} />}
            {stateFilter && <span className="chip">{t(LABEL[stateFilter])}<Link href={link({ state: undefined })} aria-label={t("Remove")}>×</Link></span>}
            {sp.cat && <span className="chip group">{t(sp.cat)}<Link href={link({ cat: undefined })} aria-label={t("Remove")}>×</Link></span>}
            <input name="q" defaultValue={sp.q ?? ""} placeholder={t("Search apps")} aria-label={t("Search apps")} />
          </form>
        </div>
        <div className="cp-right">
          <span className="pager"><span>{t("{n} apps", { n: shown.length })}</span></span>
          <span className="views">
            <Link href={link({ view: undefined })} className={list ? "" : "on"} aria-label={t("Cards")} title={t("Cards")}><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 4h6v5H3zM11 4h6v5h-6zM3 11h6v5H3zM11 11h6v5h-6z" /></svg></Link>
            <Link href={link({ view: "list" })} className={list ? "on" : ""} aria-label={t("List")} title={t("List")}><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 5h14M3 10h14M3 15h14" /></svg></Link>
          </span>
        </div>
      </div>
      {upgrades.size > 0 && (
        <div className="note" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <span>
            {upgrades.size === 1 ? t("{n} app has an update: {list}.", { n: upgrades.size, list: upgradeList }) : t("{n} apps have an update: {list}.", { n: upgrades.size, list: upgradeList })}
          </span>
          <ActionForm action={upgradeAction} module="" label={t("Update now")} />
        </div>
      )}
      <div className="apps-layout">
        <aside className="apps-side" aria-label={t("Filters")}>
          <h4>{t("Show")}</h4>
          <Link href={link({ state: undefined })} className={stateFilter ? "" : "on"}>{t("All")}<i>{stateCount()}</i></Link>
          <Link href={link({ state: "installed" })} className={stateFilter === "installed" ? "on" : ""}>{t("Installed")}<i>{stateCount("installed")}</i></Link>
          <Link href={link({ state: "available" })} className={stateFilter === "available" ? "on" : ""}>{t("Available")}<i>{stateCount("available")}</i></Link>
          <Link href={link({ state: "disabled" })} className={stateFilter === "disabled" ? "on" : ""}>{t("Disabled")}<i>{stateCount("disabled")}</i></Link>
          <h4>{t("Areas")}</h4>
          <Link href={link({ cat: undefined })} className={sp.cat ? "" : "on"}>{t("Every area")}<i>{areaCount()}</i></Link>
          {categories.filter((c) => areaCount(c) > 0 || sp.cat === c).map((c) => <Link key={c} href={link({ cat: c })} className={sp.cat === c ? "on" : ""}>{t(c)}<i>{areaCount(c)}</i></Link>)}
          <h4>{t("More")}</h4>
          <Link href={link({ kind: apps ? "all" : undefined })} className={apps ? "" : "on"}>{t("Show supporting modules")}</Link>
          <Link href="/apps/bundles">{t("Set up for your kind of business")}</Link>
        </aside>
        <div className="apps-main">
          {shown.length === 0 && <p className="muted">{t("No apps match.")}</p>}
          {list ? (
            shown.length > 0 && (
              <table className="data">
                <thead><tr><th>{t("App")}</th><th>{t("Area")}</th><th>{t("Status")}</th><th /></tr></thead>
                <tbody>
                  {shown.map((name) => (
                    <tr key={name}>
                      <td><span className="app-row"><AppIcon name={iconFor(name)} size={28} /><span><b>{t(catalogue.get(name)!.label)}</b><small className="muted">{summary(name)}</small></span></span></td>
                      <td>{t(catalogue.get(name)!.category)}</td>
                      <td>{badge(name)}</td>
                      <td>{actionsFor(name)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : (
            <div className="appgrid">
              {shown.map((name) => (
                <article className="appcard" key={name}>
                  <AppIcon name={iconFor(name)} size={56} />
                  <div className="appcard-body">
                    <h3>{t(catalogue.get(name)!.label)} {badge(name)}</h3>
                    <p className="muted">{summary(name)}</p>
                    {notes(name)}
                    {actionsFor(name)}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
