"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { APP_NAV, FALLBACK, HOSTED_IN, appForPath } from "./nav";
import { Icon, AppIcon } from "./icons";
import { useT } from "@/i18n/client";
import { LanguageSwitch } from "./language-switch";
import { CommandPalette } from "./command-palette";
import { ThemeSwitch } from "./theme-switch";
import { activitySummaryAction, type ActivityGroup } from "./activity-actions";
import { iconFor } from "../signup/apps";

export interface NavApp {
  key: string;
  label: string;
  route: string;
}

export function Navbar({ apps, user, signOut, activities = 0 }: { apps: NavApp[]; user: string | null; signOut: () => Promise<void>; activities?: number }) {
  const t = useT();
  const path = usePathname();
  const search = useSearchParams();
  const [open, setOpen] = useState<"apps" | "user" | "acts" | null>(null);
  const [acts, setActs] = useState<ActivityGroup[] | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);
  const routes = new Set(apps.map((a) => a.route));
  const own = appForPath(path);
  const current = own && HOSTED_IN[own] && routes.has(HOSTED_IN[own]!) ? HOSTED_IN[own]! : own;
  const app = current ? apps.find((a) => a.route === current) : undefined;
  const nav = current ? APP_NAV[current] ?? FALLBACK : FALLBACK;
  // A menu link into another app shows only when this person has that app.
  const reachable = (href: string) => { const r = appForPath(href.split(/[?#]/)[0]!); return !r || r === current || routes.has(r); };
  const menus = nav.menus
    ?.map((m) => ({ ...m, groups: m.groups?.map((g) => ({ ...g, items: g.items.filter((i) => reachable(i.href)) })).filter((g) => g.items.length) }))
    .filter((m) => (m.href ? reachable(m.href) : (m.groups ?? []).length > 0));

  useEffect(() => { setOpen(null); setMenu(null); }, [path]);
  // Pages a visitor opens from a link (a site, a survey, a quote, a signing request) keep Meloo's own look even when the owner previews them signed in.
  const visitorRoute = /^\/(w|s|e|d|g|m|q)\//.test(path);
  useEffect(() => { if (visitorRoute) delete document.body.dataset.app; else if (user) document.body.dataset.app = ""; }, [visitorRoute, user]);
  useEffect(() => { if (open === "acts") activitySummaryAction().then(setActs).catch(() => setActs([])); }, [open]);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) { setOpen(null); setMenu(null); } };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(null); setMenu(null); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, []);

  const here = path + (search.toString() ? "?" + search.toString() : "");
  const active = (href: string) => {
    const [p, q] = href.split("?");
    if (q) return (path === p && [...new URLSearchParams(q)].every(([k, v]) => search.get(k) === v)) || (path === p && search.toString() === "" && q === "type=customer");
    // The most specific section wins, so "Stock" is not lit up on /inventory/history.
    const best = nav.sections.filter((s) => path === s.href.split("?")[0] || path.startsWith(s.href.split("?")[0] + "/")).sort((a, b) => b.href.length - a.href.length)[0];
    return best?.href === href;
  };

  // The public front page, the sign-in pages and the pages visitors open from a link (a site, a survey, a quote, a signing request) draw their own header or none.
  const visitorPage = /^\/(w|s|e|d|g|m|q)\//.test(path);
  if (!user && (path === "/" || path.startsWith("/login") || visitorPage)) return null;

  return (
    <>
    {open === "apps" && <button className="scrim" aria-label={t("Close apps")} tabIndex={-1} onClick={() => setOpen(null)} />}
    <header className="topbar" ref={ref}>
      <div className="topbar-main">
        {user && path !== "/" && (
          <Link href="/" className="icon-btn go-home" aria-label={t("Meloo home")} title={t("Meloo home")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/meloo-symbol.svg" alt="" />
          </Link>
        )}
        {user && (
          <button className="icon-btn" aria-label={t("Apps")} aria-expanded={open === "apps"} onClick={() => setOpen(open === "apps" ? null : "apps")}>
            <Icon name="grid" size={20} />
          </button>
        )}
        {app && current ? (
          <Link href={app.route} className="brand app" aria-label={t(app.label)}>
            <AppIcon name={nav.icon} size={26} />
            <span>{t(app.label)}</span>
          </Link>
        ) : (
          <Link href="/" className="brand" aria-label={t("Meloo home")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="logo-light" src="/brand/meloo-symbol.svg" alt="" />
            <span>{t("Meloo")}</span>
          </Link>
        )}
        {user && (
          <nav className="sections" aria-label={t("Sections")}>
            {menus
              ? menus.map((m) => {
                  if (m.href) return <Link key={m.label} href={m.href} className={active(m.href) ? "on" : ""} aria-current={active(m.href) ? "page" : undefined}>{t(m.label)}</Link>;
                  const here = (m.groups ?? []).some((g) => g.items.some((i) => active(i.href)));
                  return (
                    <div key={m.label} className="nav-menu">
                      <button type="button" className={`nav-menu-btn${here ? " on" : ""}${menu === m.label ? " open" : ""}`} aria-haspopup="menu" aria-expanded={menu === m.label} onClick={() => setMenu(menu === m.label ? null : m.label)}>{t(m.label)}</button>
                      {menu === m.label && (
                        <div className="nav-panel" role="menu">
                          {(m.groups ?? []).map((g, gi) => (
                            <div key={gi} className="nav-group">
                              {g.heading && <span className="nav-heading">{t(g.heading)}</span>}
                              {g.items.map((i) => <Link key={i.href} href={i.href} role="menuitem" className={active(i.href) ? "on" : ""}>{t(i.label)}</Link>)}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              : nav.sections.map((s) => (
                  <Link key={s.href} href={s.href} className={active(s.href) ? "on" : ""} aria-current={active(s.href) ? "page" : undefined}>{t(s.label)}</Link>
                ))}
          </nav>
        )}
        <div className="topbar-end">
          {user && <CommandPalette apps={apps.map((a) => ({ label: a.label, route: a.route })).filter((a) => APP_NAV[a.route])} />}
          {user && (
            <div className="menu-wrap">
              <button className="icon-btn badged" aria-label={t("My activities")} title={t("My activities")} aria-expanded={open === "acts"} onClick={() => setOpen(open === "acts" ? null : "acts")}>
                <Icon name="clock" size={19} />
                {activities > 0 && <b className="count">{activities > 99 ? "99+" : activities}</b>}
              </button>
              {open === "acts" && (
                <div className="dropdown acts" role="menu">
                  {acts === null && <p className="muted acts-empty">{t("Working…")}</p>}
                  {acts?.length === 0 && <p className="muted acts-empty">{t("Nothing planned.")}</p>}
                  {acts?.map((g) => (
                    <Link key={g.entity} href={`/activities?entity=${encodeURIComponent(g.entity)}`} role="menuitem" className="acts-row">
                      <AppIcon name={iconFor(g.module)} size={34} />
                      <span className="acts-name">{t(g.label)} · {g.noun}</span>
                      <span className="acts-nums">
                        <b className={g.late ? "hot" : ""}>{t("{n} late", { n: g.late })}</b>
                        <b className={g.today ? "hot" : ""}>{t("{n} today", { n: g.today })}</b>
                        <b className={g.future ? "hot" : ""}>{t("{n} later", { n: g.future })}</b>
                      </span>
                    </Link>
                  ))}
                  <Link href="/activities" role="menuitem" className="acts-all">{t("View all activities")}</Link>
                </div>
              )}
            </div>
          )}
          {user ? (
            <div className="menu-wrap">
              <button className="user-btn" aria-expanded={open === "user"} onClick={() => setOpen(open === "user" ? null : "user")}>
                <span className="avatar">{user.slice(0, 1).toUpperCase()}</span>
                <span className="user-name">{user}</span>
                <Icon name="chevron" size={14} />
              </button>
              {open === "user" && (
                <div className="dropdown" role="menu">
                  <Link href="/activities" role="menuitem">{t("My activities")}</Link>
                  <Link href="/account/security" role="menuitem">{t("Sign-in security")}</Link>
                  <Link href="/account/reports" role="menuitem">{t("Reports by email")}</Link>
                  <Link href="/account/password" role="menuitem">{t("Change password")}</Link>
                  <Link href="/settings/appearance" role="menuitem">{t("Appearance")}</Link>
                  <LanguageSwitch className="in-menu" />
                  <ThemeSwitch className="in-menu" />
                  <form action={signOut}><button type="submit" role="menuitem">{t("Sign out")}</button></form>
                </div>
              )}
            </div>
          ) : (
            <><LanguageSwitch /><Link href="/login" className="btn">{t("Sign in")}</Link></>
          )}
        </div>
      </div>
      {open === "apps" && (
        <div className="launcher" role="menu">
          {apps.map((a) => {
            const n = APP_NAV[a.route] ?? FALLBACK;
            return (
              <Link key={a.key} href={a.route} role="menuitem" className="tile">
                <AppIcon name={n.icon} size={54} />
                <span>{t(a.label)}</span>
              </Link>
            );
          })}
        </div>
      )}
    </header>
    </>
  );
}
