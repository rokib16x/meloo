"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/i18n/client";
import { deleteFavouriteAction, listFavouritesAction, saveFavouriteAction } from "./favourite-actions";
import type { Favourite } from "@/platform/records/favourites";
import { PERIODS, searchHref, type Period, type SearchSpec, type SearchState } from "./search";

/** The search box of a control panel: removable chips for what is applied, a text field, and one menu with the filters and the grouping. */
export function SearchBar({ base, spec, state, placeholder }: { base: string; spec: SearchSpec; state: SearchState; placeholder: string }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const [favs, setFavs] = useState<Favourite[]>([]);
  const [favName, setFavName] = useState("");
  const [favShared, setFavShared] = useState(false);
  const [favMsg, setFavMsg] = useState("");
  const [pick, setPick] = useState(0);
  // Favourites are kept per screen; a screen with its own fixed query (/billing?type=customer) is keyed as a path (/billing/type/customer).
  const favKey = base.replace(/[?=&]/g, "/");
  const reload = () => listFavouritesAction(favKey).then(setFavs).catch(() => setFavs([]));
  useEffect(() => { if (open) void reload(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = searchHref(base, state, { page: 1 }).slice(base.length + 1);
  const apply = (f: Favourite) => { setOpen(false); router.push(f.query ? `${base}${base.includes("?") ? "&" : "?"}${f.query}` : base); };
  const save = async () => {
    const r = await saveFavouriteAction(favKey, favName, current, favShared);
    setFavMsg(r.ok ? t("Saved.") : (r.message ?? ""));
    if (r.ok) { setFavName(""); void reload(); }
  };
  const termKey = JSON.stringify(state.terms) + JSON.stringify(state.dates);
  useEffect(() => setText(""), [state.q, state.filters.join(","), state.groupBy, termKey]); // what was typed becomes a chip
  useEffect(() => {
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) { setOpen(false); setText(""); } };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, []);

  const go = (patch: Partial<SearchState>) => router.push(searchHref(base, state, patch));
  const toggle = (key: string) => go({ filters: state.filters.includes(key) ? state.filters.filter((k) => k !== key) : [...state.filters, key] });
  const groups = [...new Set(spec.filters.map((f) => f.group ?? ""))];
  const label = (key: string) => spec.filters.find((f) => f.key === key)?.label ?? key;
  const fields = spec.fields ?? [];
  const periodLabel: Record<Period, string> = { this_month: t("This month"), last_month: t("Last month"), this_quarter: t("This quarter"), last_quarter: t("Last quarter"), this_year: t("This year"), last_year: t("Last year") };
  const addTerm = (field: string, value: string) => go({ terms: { ...state.terms, [field]: [...(state.terms[field] ?? []).filter((v) => v !== value), value] } });
  const dropTerm = (field: string) => { const next = { ...state.terms }; delete next[field]; go({ terms: next }); };
  const setDate = (field: string, p: Period | null) => { const next = { ...state.dates }; if (p && next[field] !== p) next[field] = p; else delete next[field]; go({ dates: next }); };
  // While typing: search for the text, or apply a filter or grouping whose name matches it.
  const typed = text.trim();
  const typing = typed !== "";
  const suggestions: { key: string; run: () => void; node: React.ReactNode }[] = typing
    ? [
        // Plain Enter searches everywhere the screen searches by default; each field can then be picked on its own.
        { key: "q", run: () => go({ q: typed }), node: <>{t("Search for:")} <em>{typed}</em></> },
        ...fields.map((f) => ({ key: `s:${f.key}`, run: () => addTerm(f.key, typed), node: <>{t("Search {field} for:", { field: f.label })} <em>{typed}</em></> })),
        ...spec.filters.filter((f) => !state.filters.includes(f.key) && f.label.toLowerCase().includes(typed.toLowerCase())).slice(0, 6).map((f) => ({ key: `f:${f.key}`, run: () => { setText(""); toggle(f.key); }, node: <>{t("Filter:")} <b>{f.label}</b></> })),
        ...spec.groupBy.filter((g) => g.key !== state.groupBy && g.label.toLowerCase().includes(typed.toLowerCase())).slice(0, 3).map((g) => ({ key: `g:${g.key}`, run: () => { setText(""); go({ groupBy: g.key }); }, node: <>{t("Group by")} <b>{g.label}</b></> })),
      ]
    : [];
  useEffect(() => setPick(0), [text]);

  return (
    <div className="sbar" ref={box}>
      <form className="sbar-field" role="search" onSubmit={(e) => { e.preventDefault(); if (suggestions[pick]) suggestions[pick]!.run(); }}>
        {state.q && <span className="chip text">{t("Search")}: {state.q}<button type="button" aria-label={t("Remove")} onClick={() => go({ q: "" })}>×</button></span>}
        {Object.entries(state.terms).map(([k, vs]) => (
          <span className="chip text" key={`s-${k}`}>{fields.find((f) => f.key === k)?.label ?? k}: {vs.join(` ${t("or")} `)}<button type="button" aria-label={t("Remove")} onClick={() => dropTerm(k)}>×</button></span>
        ))}
        {Object.entries(state.dates).map(([k, p]) => (
          <span className="chip" key={`d-${k}`}>{spec.dates?.find((d) => d.key === k)?.label ?? k}: {periodLabel[p]}<button type="button" aria-label={t("Remove")} onClick={() => setDate(k, null)}>×</button></span>
        ))}
        {state.filters.map((k) => <span className="chip" key={k}>{label(k)}<button type="button" aria-label={t("Remove")} onClick={() => toggle(k)}>×</button></span>)}
        {state.groupBy && <span className="chip group">{t("Group by")}: {spec.groupBy.find((g) => g.key === state.groupBy)?.label}<button type="button" aria-label={t("Remove")} onClick={() => go({ groupBy: "" })}>×</button></span>}
        <input
          value={text}
          onChange={(e) => { setText(e.target.value); setOpen(false); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && suggestions.length) { e.preventDefault(); setPick((p) => (p + 1) % suggestions.length); }
            else if (e.key === "ArrowUp" && suggestions.length) { e.preventDefault(); setPick((p) => (p - 1 + suggestions.length) % suggestions.length); }
            else if (e.key === "Escape") setText("");
            else if (e.key === "Backspace" && text === "") {
              const termKeys = Object.keys(state.terms), dateKeys = Object.keys(state.dates);
              if (state.groupBy) go({ groupBy: "" });
              else if (state.filters.length) toggle(state.filters[state.filters.length - 1]!);
              else if (dateKeys.length) setDate(dateKeys[dateKeys.length - 1]!, null);
              else if (termKeys.length) dropTerm(termKeys[termKeys.length - 1]!);
              else if (state.q) go({ q: "" });
            }
          }}
          placeholder={placeholder}
          aria-label={t("Search")}
          role="combobox"
          aria-expanded={suggestions.length > 0}
          aria-controls="sbar-suggest"
          aria-activedescendant={suggestions.length ? `sbar-s-${pick}` : undefined}
        />
        <button type="button" className="sbar-toggle" aria-expanded={open} aria-label={t("Filters and grouping")} onClick={() => setOpen(!open)}>▾</button>
      </form>
      {suggestions.length > 0 && (
        <div className="sbar-suggest" id="sbar-suggest" role="listbox" aria-label={t("Suggestions")}>
          {suggestions.map((x, i) => (
            <button type="button" key={x.key} id={`sbar-s-${i}`} role="option" aria-selected={i === pick} onMouseEnter={() => setPick(i)} onClick={x.run}>{x.node}</button>
          ))}
        </div>
      )}
      {open && !typing && (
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
            {(spec.dates ?? []).map((d) => (
              <div key={d.key} className="sbar-group">
                <span className="sbar-sub">{d.label}</span>
                {PERIODS.map((p) => (
                  <button type="button" key={p} role="menuitemradio" aria-checked={state.dates[d.key] === p} className={state.dates[d.key] === p ? "on" : ""} onClick={() => setDate(d.key, p)}>{periodLabel[p]}</button>
                ))}
              </div>
            ))}
          </div>
          <div>
            <h4>{t("Favourites")}</h4>
            <div className="sbar-group">
              {favs.map((f) => (
                <span key={f.id} className="sbar-fav">
                  <button type="button" onClick={() => apply(f)}>{f.name}{f.is_shared && !f.mine ? ` · ${f.owner ?? ""}` : ""}{f.is_shared && f.mine ? " ⚑" : ""}</button>
                  {f.mine && <button type="button" aria-label={t("Remove")} onClick={async () => { await deleteFavouriteAction(f.id); void reload(); }}>×</button>}
                </span>
              ))}
              {favs.length === 0 && <span className="muted">{t("No favourites yet.")}</span>}
            </div>
            <div className="sbar-save">
              <input value={favName} onChange={(e) => setFavName(e.target.value)} placeholder={t("Name this search")} aria-label={t("Name this search")} maxLength={60} />
              <label className="inline"><input type="checkbox" checked={favShared} onChange={(e) => setFavShared(e.target.checked)} /> {t("Share with everyone")}</label>
              <button type="button" onClick={save} disabled={!favName.trim()}>{t("Save current search")}</button>
              {favMsg && <span className="muted" role="status">{favMsg}</span>}
            </div>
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
