"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { APP_NAV, FALLBACK, appForPath } from "./nav";
import { Icon, AppIcon } from "./icons";
import { useT } from "@/i18n/client";
import { LanguageSwitch } from "./language-switch";
import { CommandPalette } from "./command-palette";
import { ThemeSwitch } from "./theme-switch";

export interface NavApp {
  key: string;
  label: string;
  route: string;
}

export function Navbar({ apps, user, signOut }: { apps: NavApp[]; user: string | null; signOut: () => Promise<void> }) {
  const t = useT();
  const path = usePathname();
  const search = useSearchParams();
  const [open, setOpen] = useState<"apps" | "user" | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);
  const current = appForPath(path);
  const app = current ? apps.find((a) => a.route === current) : undefined;
  const nav = current ? APP_NAV[current] ?? FALLBACK : FALLBACK;

  useEffect(() => { setOpen(null); setMenu(null); }, [path]);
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
    if (q) return here === href || (path === p && search.toString() === "" && q === "type=customer");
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
        {user && (
          <button className="icon-btn" aria-label={t("Apps")} aria-expanded={open === "apps"} onClick={() => setOpen(open === "apps" ? null : "apps")}>
            <Icon name="grid" size={20} />
          </button>
        )}
        <Link href="/" className="brand" aria-label={t("Meloo home")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="logo-light" src="/brand/meloo-symbol.svg" alt="" />
          <span>{app ? t(app.label) : t("Meloo")}</span>
        </Link>
        {user && (
          <nav className="sections" aria-label={t("Sections")}>
            {nav.menus
              ? nav.menus.map((m) => {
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
