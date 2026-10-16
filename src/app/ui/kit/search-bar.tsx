"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/i18n/client";
import { deleteFavouriteAction, listFavouritesAction, saveFavouriteAction } from "./favourite-actions";
import type { Favourite } from "@/platform/records/favourites";
import { searchHref, type SearchSpec, type SearchState } from "./search";

/** The search box of a control panel: removable chips for what is applied, a text field, and one menu with the filters and the grouping. */
export function SearchBar({ base, spec, state, placeholder }: { base: string; spec: SearchSpec; state: SearchState; placeholder: string }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(state.q);
  const box = useRef<HTMLDivElement>(null);
  const [favs, setFavs] = useState<Favourite[]>([]);
  const [favName, setFavName] = useState("");
  const [favShared, setFavShared] = useState(false);
  const [favMsg, setFavMsg] = useState("");
  const reload = () => listFavouritesAction(base).then(setFavs).catch(() => setFavs([]));
  useEffect(() => { if (open) void reload(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = searchHref(base, state, { page: 1 }).split("?")[1] ?? "";
  const apply = (f: Favourite) => { setOpen(false); router.push(f.query ? `${base}?${f.query}` : base); };
  const save = async () => {
    const r = await saveFavouriteAction(base, favName, current, favShared);
    setFavMsg(r.ok ? t("Saved.") : (r.message ?? ""));
    if (r.ok) { setFavName(""); void reload(); }
  };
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
