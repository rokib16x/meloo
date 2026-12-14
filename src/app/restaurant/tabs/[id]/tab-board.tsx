"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { useT } from "@/i18n/client";
import { addLineAction, moveAction, payAction, qtyAction, sendAction, voidLineAction, voidTabAction } from "../../actions";

export interface BoardItem {
  id: string; name: string; price: string; station: string;
  groups: { id: string; name: string; min: number; max: number; options: { id: string; name: string; extra: string }[] }[];
}
export interface BoardLine { id: string; pid: string; name: string; qty: string; unit: string; total: string; options: string; note: string | null; status: "new" | "sent" | "void"; paid: boolean }

const num = (s: string) => String(Number(s));

export function TabBoard({ tabId, open, items, lines, subtotal, taxRate, servicePct, shifts, freeTables, canVoidSent, final }: {
  tabId: string; open: boolean; items: BoardItem[]; lines: BoardLine[]; subtotal: string; taxRate: string; servicePct: string;
  shifts: { id: string; label: string }[]; freeTables: { id: string; name: string }[]; canVoidSent: boolean; final?: { tax: string; total: string };
}) {
  const t = useT();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [station, setStation] = useState<"all" | "kitchen" | "bar">("all");
  const [picking, setPicking] = useState<BoardItem | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [method, setMethod] = useState<"cash" | "card" | "mobile">("cash");
  const [shift, setShift] = useState(shifts[0]?.id ?? "");
  const [tendered, setTendered] = useState("");
  const [split, setSplit] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();

  const shown = useMemo(() => items.filter((i) => (station === "all" || i.station === station) && i.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 80), [items, q, station]);
  const inCart = useMemo(() => { const m = new Map<string, number>(); for (const l of lines) if (l.status !== "void") m.set(l.pid, (m.get(l.pid) ?? 0) + Number(l.qty)); return m; }, [lines]);
  const hasBar = items.some((i) => i.station === "bar");
  // A visual aid only: the till recomputes the VAT and total in the database.
  // Items ticked for a part payment (split the bill): the till then charges only those.
  const picked = lines.filter((l) => split.has(l.id) && l.status === "sent" && !l.paid);
  const sub = picked.length ? picked.reduce((n, l) => n + Math.round(Number(l.total) * 100), 0) : Math.round(Number(subtotal) * 100);
  // The service charge is its own line on the bill, taxed like the others, so its VAT is rounded on its own as the till does.
  const charge = open && Number(servicePct) > 0 ? Math.round((sub * Number(servicePct)) / 100) : 0;
  const tax = Math.round((sub * Number(taxRate)) / 100) + Math.round((charge * Number(taxRate)) / 100);
  const total = final ? Number(final.total) : (sub + charge + tax) / 100;
  const taxShown = final ? final.tax : (tax / 100).toFixed(2);

  const act = (work: () => Promise<{ ok: boolean; message?: string }>) => {
    setError("");
    start(async () => {
      const r = await work();
      if (!r.ok) setError(r.message ?? t("Something went wrong."));
      else router.refresh();
    });
  };

  const tap = (item: BoardItem) => {
    if (!open) return;
    if (item.groups.length === 0) return act(() => addLineAction({ tabId, productId: item.id, modifierIds: [] }));
    setPicking(item); setChosen(new Set()); setNote("");
  };
  const toggle = (g: BoardItem["groups"][number], id: string) => {
    setChosen((c) => {
      const n = new Set(c);
      const inGroup = g.options.filter((o) => n.has(o.id)).map((o) => o.id);
      if (n.has(id)) n.delete(id);
      else {
        if (g.max === 1) inGroup.forEach((x) => n.delete(x));
        else if (inGroup.length >= g.max) return n;
        n.add(id);
      }
      return n;
    });
  };
  const confirmPick = () => {
    if (!picking) return;
    const item = picking;
    start(async () => {
      const r = await addLineAction({ tabId, productId: item.id, modifierIds: [...chosen], note: note || undefined });
      if (!r.ok) { setError(r.message); return; }
      setPicking(null); router.refresh();
    });
  };

  return (
    <div className="till">
      <section className="till-products" aria-label={t("Menu")}>
        <div className="till-top">
          {hasBar && (
            <div className="till-cats" role="tablist" aria-label={t("Menu")}>
              {([["all", t("All")], ["kitchen", t("Food")], ["bar", t("Drinks")]] as const).map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={station === k} className={`cat-${k}${station === k ? " on" : ""}`} onClick={() => setStation(k)}>{label}</button>)}
            </div>
          )}
          <input className="till-search" type="search" placeholder={t("Search the menu")} value={q} onChange={(e) => setQ(e.target.value)} disabled={!open} />
        </div>
        <div className="till-grid">
          {shown.map((i) => (
            <button key={i.id} type="button" className={`till-item st-${i.station}`} disabled={!open} onClick={() => tap(i)}>
              {(inCart.get(i.id) ?? 0) > 0 && <span className="till-item-qty">{num(String(inCart.get(i.id)))}</span>}
              <span className="till-item-name">{i.name}</span>
              <span className="till-item-price num">{num(i.price)}{i.groups.length > 0 ? " · " + t("choices") : ""}</span>
            </button>
          ))}
        </div>
      </section>

      <aside className="till-cart" aria-label={t("Tab")}>
        <ul className="till-lines">
          {lines.map((l) => (
            <li key={l.id} className={l.status === "void" ? "voided" : ""}>
              <div className="till-line-name">{open && l.status === "sent" && !l.paid && <input type="checkbox" aria-label={t("Pay this item separately")} checked={split.has(l.id)} onChange={() => setSplit((c) => { const n = new Set(c); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n; })} style={{ marginRight: 6 }} />}{l.name}{l.paid && <span className="badge ok" style={{ marginLeft: 6 }}>{t("paid")}</span>}{l.status === "sent" && <span className="badge ok" style={{ marginLeft: 6 }}>{t("sent")}</span>}{l.status === "void" && <span className="badge bad" style={{ marginLeft: 6 }}>{t("void")}</span>}
                <div className="muted">{[l.options, l.note].filter(Boolean).join(" · ")}</div></div>
              <div className="till-qty">
                {open && l.status === "new" ? (<><button type="button" aria-label={t("Less")} onClick={() => act(() => qtyAction(l.id, String(Number(l.qty) - 1)))}>−</button><span className="num">{num(l.qty)}</span><button type="button" aria-label={t("More")} onClick={() => act(() => qtyAction(l.id, String(Number(l.qty) + 1)))}>+</button></>) : <span className="num">×{num(l.qty)}</span>}
              </div>
              <div className="num till-line-total">{l.total}</div>
              {open && l.status !== "void" && !l.paid && (l.status === "new" || canVoidSent) && <button type="button" className="btn ghost small till-void" onClick={() => act(() => voidLineAction(l.id))}>{t("Void")}</button>}
            </li>
          ))}
          {lines.length === 0 && <li className="muted">{t("Tap an item to add it.")}</li>}
        </ul>
        <dl className="till-totals num">
          <div><dt>{picked.length ? t("Selected items") : t("Subtotal")}</dt><dd>{(sub / 100).toFixed(2)}</dd></div>
          {charge > 0 && <div><dt>{t("Service charge {pct}%", { pct: Number(servicePct) })}</dt><dd>{(charge / 100).toFixed(2)}</dd></div>}
          <div><dt>{final ? t("VAT") : t("VAT {rate}%", { rate: taxRate })}</dt><dd>{taxShown}</dd></div>
          <div className="big"><dt>{t("Total")}</dt><dd>{total.toFixed(2)}</dd></div>
        </dl>
        {error && <p role="alert" className="badge bad msg">{error}</p>}
        {open && (
          <>
            <button className="btn ghost" type="button" disabled={pending || !lines.some((l) => l.status === "new")} onClick={() => act(() => sendAction(tabId))}>{t("Send to kitchen")}</button>
            {freeTables.length > 0 && (
              <label className="till-tender">{t("Move to table")}
                <select defaultValue="" onChange={(e) => e.target.value && act(() => moveAction(tabId, e.target.value))}><option value="">—</option>{freeTables.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
              </label>
            )}
            {shifts.length === 0 ? <p className="note">{t("Open a shift in Point of sale to take payment.")}</p> : (
              <>
                <div className="till-methods" role="radiogroup" aria-label={t("Payment method")}>
                  {(["cash", "card", "mobile"] as const).map((m) => <button key={m} type="button" role="radio" aria-checked={method === m} className={method === m ? "on" : ""} onClick={() => setMethod(m)}>{m === "cash" ? t("Cash") : m === "card" ? t("Card") : t("Mobile")}</button>)}
                </div>
                {shifts.length > 1 && <select value={shift} onChange={(e) => setShift(e.target.value)}>{shifts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>}
                {method === "cash" && <label className="till-tender">{t("Cash received")}<input inputMode="decimal" placeholder={total.toFixed(2)} value={tendered} onChange={(e) => setTendered(e.target.value)} /></label>}
                <button className="btn lg till-charge" type="button" disabled={pending || lines.every((l) => l.status === "void" || l.paid) || lines.length === 0}
                  onClick={() => act(async () => { const r = await payAction({ tabId, sessionId: shift, method, amount: method === "cash" && tendered ? tendered : total.toFixed(2), lineIds: picked.map((l) => l.id) }); if (r.ok) { setSplit(new Set()); setTendered(""); } return r; })}>{pending ? t("Working…") : picked.length ? t("Pay selected {amount}", { amount: total.toFixed(2) }) : t("Pay {amount}", { amount: total.toFixed(2) })}</button>
              </>
            )}
            <button className="btn ghost small" type="button" style={{ marginLeft: 0 }} onClick={() => confirm(t("Cancel this tab?")) && act(() => voidTabAction(tabId))}>{t("Cancel tab")}</button>
          </>
        )}
      </aside>

      {picking && (
        <div className="sheet-scrim" role="presentation" onClick={() => setPicking(null)}>
          <div className="sheet" role="dialog" aria-label={picking.name} onClick={(e) => e.stopPropagation()}>
            <h2>{picking.name}</h2>
            {picking.groups.map((g) => (
              <fieldset key={g.id}>
                <legend>{g.name} <span className="muted">{g.min > 0 ? t("choose {n}", { n: g.min }) : t("optional")}{g.max > 1 ? ", " + t("up to {n}", { n: g.max }) : ""}</span></legend>
                <div className="chips">
                  {g.options.map((o) => <button key={o.id} type="button" className={`chip-btn ${chosen.has(o.id) ? "on" : ""}`} aria-pressed={chosen.has(o.id)} onClick={() => toggle(g, o.id)}>{o.name}{Number(o.extra) > 0 ? ` +${num(o.extra)}` : ""}</button>)}
                </div>
              </fieldset>
            ))}
            <label className="till-tender">{t("Note for the kitchen")}<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></label>
            {error && <p role="alert" className="badge bad msg">{error}</p>}
            <div className="actions"><button className="btn" type="button" disabled={pending} onClick={confirmPick}>{t("Add to tab")}</button><button className="btn ghost" type="button" onClick={() => setPicking(null)}>{t("Cancel")}</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
