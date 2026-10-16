"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/i18n/client";
import { searchHref, type SearchSpec, type SearchState } from "./search";

/** The search box of a control panel: removable chips for what is applied, a text field, and one menu with the filters and the grouping. */
export function SearchBar({ base, spec, state, placeholder }: { base: string; spec: SearchSpec; state: SearchState; placeholder: string }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(state.q);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setText(state.q), [state.q]);
  useEffect(() => {
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, []);

  const go = (patch: Partial<SearchState>) => router.push(searchHref(base, state, patch));
  const toggle = (key: string) => go({ filters: state.filters.includes(key) ? state.filters.filter((k) => k !== key) : [...state.filters, key] });
  const groups = [...new Set(spec.filters.map((f) => f.group ?? ""))];
  const label = (key: string) => spec.filters.find((f) => f.key === key)?.label ?? key;

  return (
    <div className="sbar" ref={box}>
      <form className="sbar-field" role="search" onSubmit={(e) => { e.preventDefault(); go({ q: text.trim() }); }}>
        {state.q && <span className="chip">{t("Search")}: {state.q}<button type="button" aria-label={t("Remove")} onClick={() => go({ q: "" })}>×</button></span>}
        {state.filters.map((k) => <span className="chip" key={k}>{label(k)}<button type="button" aria-label={t("Remove")} onClick={() => toggle(k)}>×</button></span>)}
        {state.groupBy && <span className="chip group">{t("Group by")}: {spec.groupBy.find((g) => g.key === state.groupBy)?.label}<button type="button" aria-label={t("Remove")} onClick={() => go({ groupBy: "" })}>×</button></span>}
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={t("Search")} />
        <button type="button" className="sbar-toggle" aria-expanded={open} aria-label={t("Filters and grouping")} onClick={() => setOpen(!open)}>▾</button>
      </form>
      {open && (
        <div className="sbar-menu">
          <div>
            <h4>{t("Filters")}</h4>
            {groups.map((g) => (
              <div key={g} className="sbar-group">
                {spec.filters.filter((f) => (f.group ?? "") === g).map((f) => (
                  <button type="button" key={f.key} role="menuitemcheckbox" aria-checked={state.filters.includes(f.key)} className={state.filters.includes(f.key) ? "on" : ""} onClick={() => toggle(f.key)}>{f.label}</button>
                ))}
              </div>
            ))}
          </div>
          {spec.groupBy.length > 0 && (
            <div>
              <h4>{t("Group by")}</h4>
              <div className="sbar-group">
                {spec.groupBy.map((g) => (
                  <button type="button" key={g.key} role="menuitemradio" aria-checked={state.groupBy === g.key} className={state.groupBy === g.key ? "on" : ""} onClick={() => go({ groupBy: state.groupBy === g.key ? "" : g.key })}>{g.label}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
