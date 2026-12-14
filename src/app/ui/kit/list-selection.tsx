"use client";

import { createContext, useContext, useEffect, useMemo, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { useT } from "@/i18n/client";
import type { Result } from "../result";

/** A bulk action a list offers on the ticked rows ("Confirm", "Post"). The server action runs the single-record service per row. */
export interface BulkAction {
  label: string; run: (ids: string[]) => Promise<Result>;
  /** Shown in the "Actions" menu instead of as a button: for lists with many actions (one per refuse reason, say). */
  menu?: boolean;
}

interface SelectionState { ids: string[]; selected: Set<string>; toggle: (id: string) => void; setAll: (on: boolean) => void }
const SelectionContext = createContext<SelectionState | null>(null);

/**
 * Wraps a list so its rows can be ticked. While anything is ticked, the control panel's search gives way to
 * "N selected ×", the list's bulk actions and Export (the ticked rows as a CSV file).
 * Put <AllCheck /> as the first header cell and <RowCheck id=… /> as the first cell of each row.
 */
export function Selectable({ ids, actions = [], children }: { ids: string[]; actions?: BulkAction[]; children: React.ReactNode }) {
  const t = useT();
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [message, setMessage] = useState<Result>(undefined);
  const [pending, start] = useTransition();
  const idKey = ids.join(",");
  // A new page of rows starts with nothing ticked.
  useEffect(() => setSelected(new Set()), [idKey]);
  useEffect(() => setSlot(document.getElementById("cp-selection")), []);
  useEffect(() => { if (!message) return; const h = setTimeout(() => setMessage(undefined), 5000); return () => clearTimeout(h); }, [message]);

  const state = useMemo<SelectionState>(() => ({
    ids,
    selected,
    toggle: (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }),
    setAll: (on) => setSelected(on ? new Set(ids) : new Set()),
  }), [ids, selected]); // eslint-disable-line react-hooks/exhaustive-deps

  const picked = ids.filter((id) => selected.has(id));
  const exportCsv = () => {
    const table = document.querySelector<HTMLTableElement>("[data-selectable] table");
    if (!table) return;
    const cell = (c: Element) => `"${(c.textContent ?? "").replace(/\s+/g, " ").trim().replace(/"/g, '""')}"`;
    const head = [...table.querySelectorAll("thead th:not(.sel)")].map(cell).join(",");
    const rows = [...table.querySelectorAll<HTMLTableRowElement>("tbody tr[data-id]")].filter((r) => selected.has(r.dataset.id!)).map((r) => [...r.querySelectorAll("td:not(.sel)")].map(cell).join(","));
    const blob = new Blob([[head, ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "export.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const runAction = (a: BulkAction) => start(async () => {
    const r = await a.run(picked);
    setMessage(r);
    if (r?.ok) { setSelected(new Set()); router.refresh(); }
  });
  const bar = picked.length > 0 && (
    <div className="selbar" role="toolbar" aria-label={t("Selected rows")}>
      <span className="selchip">
        <b>{t("{n} selected", { n: picked.length })}</b>
        <button type="button" aria-label={t("Clear selection")} onClick={() => setSelected(new Set())}>×</button>
      </span>
      {actions.filter((a) => !a.menu).map((a) => (
        <button key={a.label} type="button" className="btn ghost" disabled={pending} onClick={() => runAction(a)}>{a.label}</button>
      ))}
      {actions.some((a) => a.menu) && (
        <details className="selmore">
          <summary className="btn ghost">{t("Actions")}</summary>
          <div className="selmore-menu" role="menu">{actions.filter((a) => a.menu).map((a) => (
            <button key={a.label} type="button" role="menuitem" disabled={pending} onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; runAction(a); }}>{a.label}</button>
          ))}</div>
        </details>
      )}
      <button type="button" className="btn ghost" onClick={exportCsv}>{t("Export")}</button>
      {pending && <span className="muted" role="status">{t("Working…")}</span>}
    </div>
  );
  return (
    <SelectionContext.Provider value={state}>
      {slot && bar ? createPortal(bar, slot) : bar}
      {message && <p className={`badge ${message.ok ? "ok" : "bad"} msg`} role="status">{message.message}</p>}
      <div data-selectable="">{children}</div>
    </SelectionContext.Provider>
  );
}

/** The header cell that ticks every row on this page. */
export function AllCheck() {
  const t = useT();
  const s = useContext(SelectionContext);
  if (!s) return <th className="sel" />;
  const all = s.ids.length > 0 && s.ids.every((id) => s.selected.has(id));
  const some = !all && s.ids.some((id) => s.selected.has(id));
  return (
    <th className="sel">
      <input type="checkbox" aria-label={t("Select all")} checked={all} ref={(el) => { if (el) el.indeterminate = some; }} onChange={(e) => s.setAll(e.target.checked)} />
    </th>
  );
}

/** The first cell of a row: its tick box. */
export function RowCheck({ id }: { id: string }) {
  const t = useT();
  const s = useContext(SelectionContext);
  if (!s) return <td className="sel" />;
  return (
    <td className="sel" onClick={(e) => e.stopPropagation()}>
      <input type="checkbox" aria-label={t("Select")} checked={s.selected.has(id)} onChange={() => s.toggle(id)} />
    </td>
  );
}
