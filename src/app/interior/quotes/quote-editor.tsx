"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";

interface Line { description: string; unit: string; qty: string; unitPrice: string; unitCost: string }
interface Phase { name: string; days: string; lines: Line[] }

const blankLine = (): Line => ({ description: "", unit: "lot", qty: "1", unitPrice: "0", unitCost: "0" });
const blankPhase = (): Phase => ({ name: "", days: "", lines: [blankLine()] });
const cents = (v: string) => Math.round(Number(v) * 100) || 0;
const fmt = (c: number) => (c / 100).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Phases with lines. Submits as JSON in one hidden field. Totals here are a visual aid; the database computes the real ones. */
export function QuoteEditor({ initial, discountPct, readOnly = false }: { initial: Phase[]; discountPct: string; readOnly?: boolean }) {
  const t = useT();
  const [phases, setPhases] = useState<Phase[]>(initial.length ? initial : [blankPhase()]);
  const setPhase = (i: number, patch: Partial<Phase>) => setPhases((ps) => ps.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  const setLine = (i: number, j: number, patch: Partial<Line>) => setPhases((ps) => ps.map((p, k) => (k === i ? { ...p, lines: p.lines.map((l, m) => (m === j ? { ...l, ...patch } : l)) } : p)));
  const phaseTotal = (p: Phase) => p.lines.reduce((n, l) => n + Math.round(Number(l.qty) * cents(l.unitPrice)), 0);
  const gross = phases.reduce((n, p) => n + phaseTotal(p), 0);
  const cost = phases.reduce((n, p) => n + p.lines.reduce((m, l) => m + Math.round(Number(l.qty) * cents(l.unitCost)), 0), 0);
  const net = Math.round((gross * (100 - Number(discountPct || 0))) / 100);
  return (
    <div className="qe">
      <input type="hidden" name="phases" value={JSON.stringify(phases)} />
      {phases.map((p, i) => (
        <section className="card qe-phase" key={i}>
          <header>
            <input value={p.name} readOnly={readOnly} placeholder={t("Phase {n} name", { n: i + 1 })} aria-label={t("Phase name")} onChange={(e) => setPhase(i, { name: e.target.value })} />
            <input value={p.days} readOnly={readOnly} placeholder={t("Days")} inputMode="numeric" aria-label={t("Days")} style={{ width: 80 }} onChange={(e) => setPhase(i, { days: e.target.value })} />
            <strong className="num">{fmt(phaseTotal(p))}</strong>
            {!readOnly && phases.length > 1 && <button type="button" className="btn ghost small" onClick={() => setPhases((ps) => ps.filter((_, k) => k !== i))}>{t("Remove")}</button>}
          </header>
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Work")}</th><th style={{ width: 70 }}>{t("Unit")}</th><th style={{ width: 90 }}>{t("Qty")}</th><th style={{ width: 120 }}>{t("Price")}</th><th style={{ width: 120 }}>{t("Our cost")}</th>{!readOnly && <th style={{ width: 50 }} />}</tr></thead>
            <tbody>
              {p.lines.map((l, j) => (
                <tr key={j}>
                  <td><input value={l.description} readOnly={readOnly} aria-label={t("Work")} onChange={(e) => setLine(i, j, { description: e.target.value })} style={{ width: "100%" }} /></td>
                  <td><input value={l.unit} readOnly={readOnly} aria-label={t("Unit")} onChange={(e) => setLine(i, j, { unit: e.target.value })} style={{ width: "100%" }} /></td>
                  <td><input value={l.qty} readOnly={readOnly} inputMode="decimal" aria-label={t("Quantity")} onChange={(e) => setLine(i, j, { qty: e.target.value })} style={{ width: "100%" }} /></td>
                  <td><input value={l.unitPrice} readOnly={readOnly} inputMode="decimal" aria-label={t("Price")} onChange={(e) => setLine(i, j, { unitPrice: e.target.value })} style={{ width: "100%" }} /></td>
                  <td><input value={l.unitCost} readOnly={readOnly} inputMode="decimal" aria-label={t("Our cost")} onChange={(e) => setLine(i, j, { unitCost: e.target.value })} style={{ width: "100%" }} /></td>
                  {!readOnly && <td><button type="button" className="btn ghost small" aria-label={t("Remove line")} onClick={() => setPhase(i, { lines: p.lines.length > 1 ? p.lines.filter((_, m) => m !== j) : p.lines })}>✕</button></td>}
                </tr>
              ))}
            </tbody>
          </table></div>
          {!readOnly && <button type="button" className="btn ghost small" style={{ marginLeft: 0 }} onClick={() => setPhase(i, { lines: [...p.lines, blankLine()] })}>{t("+ Add work")}</button>}
        </section>
      ))}
      {!readOnly && <button type="button" className="btn ghost" onClick={() => setPhases((ps) => [...ps, blankPhase()])}>{t("+ Add phase")}</button>}
      <p className="muted num">{t("Before discount {gross} · after {pct}% discount {net} · expected cost {cost} · expected margin {margin}", { gross: fmt(gross), pct: discountPct || 0, net: fmt(net), cost: fmt(cost), margin: fmt(net - cost) })}</p>
    </div>
  );
}
