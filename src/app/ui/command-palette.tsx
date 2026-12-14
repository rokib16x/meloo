"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { APP_NAV, FALLBACK } from "./nav";
import { searchAction, type Hit } from "./search-actions";

interface Item { group: string; label: string; hint: string; href: string }

/** Ctrl or Cmd + K: jump to any app or section, or find a record by name or number, from anywhere. */
export function CommandPalette({ apps }: { apps: { label: string; route: string }[] }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const seed = useRef("");
  const home = usePathname() === "/";

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // On the home screen, just start typing (like ERP): the palette opens with that first character.
      if (home && !e.metaKey && !e.ctrlKey && !e.altKey && !e.isComposing && e.key.length === 1 && e.key !== " ") {
        const el = e.target as HTMLElement | null;
        const typing = el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
        if (!typing) { e.preventDefault(); seed.current = e.key; setOpen(true); return; }
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); }
      if (e.key === "Escape") setOpen(false);
    };
    const ask = () => setOpen(true);
    window.addEventListener("keydown", key);
    window.addEventListener("meloo:palette", ask);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("meloo:palette", ask); };
  }, [home]);
  useEffect(() => { if (open) { setQ(seed.current); seed.current = ""; setHits([]); setAt(0); setTimeout(() => input.current?.focus(), 0); } }, [open]);

  // The places you can go: every app, and each of its sections.
  const places = useMemo<Item[]>(() => apps.flatMap((a) => {
    const nav = APP_NAV[a.route] ?? FALLBACK;
    return [{ group: "Go to", label: t(a.label), hint: "", href: a.route }, ...nav.sections.map((s) => ({ group: "Go to", label: `${t(a.label)} › ${t(s.label)}`, hint: "", href: s.href }))];
  }), [apps, t]);

  useEffect(() => {
    if (!open || q.trim().length < 2) { setHits([]); return; }
    let live = true;
    const timer = setTimeout(() => searchAction(q).then((r) => live && setHits(r)).catch(() => undefined), 180);
    return () => { live = false; clearTimeout(timer); };
  }, [q, open]);

  const needle = q.trim().toLowerCase();
  const items: Item[] = [
    ...(needle ? places.filter((p) => p.label.toLowerCase().includes(needle)).slice(0, 8) : places.slice(0, 8)),
    ...hits.map((h) => ({ ...h, group: h.group })),
  ];
  useEffect(() => setAt(0), [q]);

  const go = (href: string) => { setOpen(false); router.push(href); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => Math.min(i + 1, items.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)); }
    if (e.key === "Enter" && items[at]) { e.preventDefault(); go(items[at]!.href); }
  };

  return (
    <>
      <button type="button" className="search-btn" onClick={() => setOpen(true)} aria-label={t("Search or jump to…")}>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
        <span>{t("Search or jump to…")}</span><kbd>⌘K</kbd>
      </button>
      {open && (
        <div className="palette-scrim" role="presentation" onMouseDown={() => setOpen(false)}>
          <div className="palette" role="dialog" aria-label={t("Search or jump to…")} onMouseDown={(e) => e.stopPropagation()}>
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder={t("Type an app, a section, a name or a number")} aria-label={t("Search")} />
            <ul>
              {items.length === 0 && <li className="empty">{t("Nothing found.")}</li>}
              {items.map((it, i) => (
                <li key={it.group + it.href + i} className={i === at ? "on" : ""}>
                  {(i === 0 || items[i - 1]!.group !== it.group) && <div className="group">{t(it.group)}</div>}
                  <Link href={it.href} onClick={(e) => { e.preventDefault(); go(it.href); }}><span>{it.label}</span><span className="muted">{it.hint}</span></Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
