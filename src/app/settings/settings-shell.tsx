"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useT } from "@/i18n/client";
import { AppIcon } from "../ui/icons";

export interface SettingBlock { key: string; title: string; text?: string; stat?: string; links?: { label: string; href: string }[]; action?: React.ReactNode }
export interface SettingSection { id: string; title: string; blocks: SettingBlock[] }
export interface SettingGroup { id: string; label: string; icon: string; sections: SettingSection[] }

/** Settings in one scroll, the way a person looks for them: a list of areas on the left, sections of blocks on the right, and a search over all of it. */
export function SettingsShell({ groups }: { groups: SettingGroup[] }) {
  const t = useT();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(groups[0]?.id ?? "");
  const needle = q.trim().toLowerCase();

  const shown = useMemo(() => groups.map((g) => ({
    ...g,
    sections: g.sections.map((s) => ({ ...s, blocks: s.blocks.filter((b) => !needle || `${g.label} ${s.title} ${b.title} ${b.text ?? ""} ${(b.links ?? []).map((l) => l.label).join(" ")}`.toLowerCase().includes(needle)) })).filter((s) => s.blocks.length > 0),
  })).filter((g) => g.sections.length > 0), [groups, needle]);

  // Light up the area that is on screen as the page is scrolled.
  useEffect(() => {
    const els = shown.map((g) => document.getElementById(`grp-${g.id}`)).filter(Boolean) as HTMLElement[];
    if (!els.length) return;
    const io = new IntersectionObserver((entries) => {
      const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (top) setActive(top.target.id.slice(4));
    }, { rootMargin: "-80px 0px -65% 0px" });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [shown]);

  return (
    <>
      <div className="cpanel">
        <div className="cp-left"><nav className="cp-crumbs"><h1>{t("Settings")}</h1></nav></div>
        <div className="cp-mid">
          <div className="sbar-field" role="search">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search settings")} aria-label={t("Search settings")} />
            {q && <button type="button" className="sbar-toggle" aria-label={t("Remove")} onClick={() => setQ("")}>×</button>}
          </div>
        </div>
        <div className="cp-right" />
      </div>
      <div className="settings-layout">
        <aside className="settings-side" aria-label={t("Areas")}>
          {shown.map((g) => (
            <a key={g.id} href={`#grp-${g.id}`} className={active === g.id ? "on" : ""} onClick={() => setActive(g.id)}>
              {g.id === "general" ? <span className="gen-icon"><AppIcon name="settings" size={24} /></span> : <AppIcon name={g.icon} size={24} />}
              <span>{g.label}</span>
            </a>
          ))}
        </aside>
        <div className="settings-main">
          {shown.length === 0 && <p className="muted">{t("No settings match.")}</p>}
          {shown.map((g) => (
            <div key={g.id} id={`grp-${g.id}`} className="settings-group">
              {g.id !== "general" && <h2 className="settings-app"><AppIcon name={g.icon} size={26} />{g.label}</h2>}
              {g.sections.map((s) => (
                <section key={s.id} className="settings-section">
                  <h3>{s.title}</h3>
                  <div className="settings-blocks">
                    {s.blocks.map((b) => (
                      <div key={b.key} className="sblock">
                        <b>{b.title}</b>
                        {b.stat && <span className="sblock-stat">{b.stat}</span>}
                        {b.text && <p className="muted">{b.text}</p>}
                        {b.action}
                        {b.links?.map((l) => <Link key={l.href + l.label} href={l.href} className="sblock-link">→ {l.label}</Link>)}
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
