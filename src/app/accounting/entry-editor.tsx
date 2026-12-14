"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";

export interface Opt {
  id: string;
  label: string;
}
export interface EditorLine {
  accountId: string;
  partyId: string;
  debit: string;
  credit: string;
  description: string;
  tags: Record<string, string>;
  /** A line split across several tags of one category, with shares in percent. */
  split?: Record<string, { valueId: string; share: string }[]>;
}
export interface DimensionOpt {
  id: string;
  name: string;
  values: Opt[];
}

/** Journal entry lines. Shows running totals so the entry can be balanced before saving. */
export function EntryEditor({ accounts, parties, dimensions, initial }: { accounts: Opt[]; parties: Opt[]; dimensions: DimensionOpt[]; initial: EditorLine[] }) {
  const t = useT();
  const blank = (): EditorLine => ({ accountId: accounts[0]?.id ?? "", partyId: "", debit: "", credit: "", description: "", tags: {} });
  const [rows, setRows] = useState<EditorLine[]>(initial.length ? initial : [blank(), blank()]);
  const set = (i: number, patch: Partial<EditorLine>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  // Totals are only a visual aid (cents as integers); the database checks the real balance when posting.
  const cents = (v: string) => Math.round(Number(v || 0) * 100);
  const d = rows.reduce((n, r) => n + cents(r.debit), 0);
  const c = rows.reduce((n, r) => n + cents(r.credit), 0);
  const fmt = (n: number) => (n / 100).toFixed(2);

  return (
    <div>
      <input type="hidden" name="lines" value={JSON.stringify(rows)} />
      <div className="scroll">
        <table className="data">
          <thead>
            <tr><th>{t("Account")}</th><th>{t("Customer / supplier")}</th><th>{t("Debit")}</th><th>{t("Credit")}</th><th>{t("Note")}</th>{dimensions.map((x) => <th key={x.id}>{x.name}</th>)}<th /></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>
                  <select value={r.accountId} onChange={(e) => set(i, { accountId: e.target.value })} aria-label={t("Account")}>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.label}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <select value={r.partyId} onChange={(e) => set(i, { partyId: e.target.value })} aria-label={t("Customer or supplier")}>
                    <option value="">—</option>
                    {parties.map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                </td>
                <td><input value={r.debit} inputMode="decimal" onChange={(e) => set(i, { debit: e.target.value, credit: e.target.value ? "" : r.credit })} style={{ width: 100 }} aria-label={t("Debit")} /></td>
                <td><input value={r.credit} inputMode="decimal" onChange={(e) => set(i, { credit: e.target.value, debit: e.target.value ? "" : r.debit })} style={{ width: 100 }} aria-label={t("Credit")} /></td>
                <td><input value={r.description} onChange={(e) => set(i, { description: e.target.value })} aria-label={t("Note")} /></td>
                {dimensions.map((dim) => {
                  const parts = r.split?.[dim.id];
                  const setParts = (next: { valueId: string; share: string }[] | null) => {
                    const split = { ...(r.split ?? {}) };
                    if (next) split[dim.id] = next;
                    else delete split[dim.id];
                    set(i, { split });
                  };
                  const options = (
                    <>
                      <option value="">—</option>
                      {dim.values.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                    </>
                  );
                  if (parts) {
                    const total = parts.reduce((n, x) => n + Math.round(Number(x.share || 0) * 100), 0);
                    return (
                      <td key={dim.id}>
                        {parts.map((x, k) => (
                          <div key={k} style={{ display: "flex", gap: 4, alignItems: "center", marginBottom: 2 }}>
                            <select value={x.valueId} aria-label={dim.name} onChange={(e) => setParts(parts.map((y, m) => (m === k ? { ...y, valueId: e.target.value } : y)))}>{options}</select>
                            <input value={x.share} inputMode="decimal" style={{ width: 56 }} aria-label={t("Share in percent")} onChange={(e) => setParts(parts.map((y, m) => (m === k ? { ...y, share: e.target.value } : y)))} />%
                            <button type="button" className="btn ghost small" aria-label={t("Remove")} onClick={() => setParts(parts.length > 1 ? parts.filter((_, m) => m !== k) : null)}>✕</button>
                          </div>
                        ))}
                        <button type="button" className="btn ghost small" onClick={() => setParts([...parts, { valueId: "", share: "" }])}>{t("Add a tag")}</button>
                        {total !== 10000 && <span className="muted"> {t("{n}% of 100%", { n: (total / 100).toString() })}</span>}
                      </td>
                    );
                  }
                  return (
                    <td key={dim.id}>
                      <select
                        value={r.tags[dim.id] ?? ""}
                        aria-label={dim.name}
                        onChange={(e) => {
                          const tags = { ...r.tags };
                          if (e.target.value) tags[dim.id] = e.target.value;
                          else delete tags[dim.id];
                          set(i, { tags });
                        }}
                      >{options}</select>
                      <button type="button" className="btn ghost small" title={t("Split this line across several tags")} onClick={() => setParts([{ valueId: r.tags[dim.id] ?? "", share: "50" }, { valueId: "", share: "50" }])}>{t("Split")}</button>
                    </td>
                  );
                })}
                <td><button type="button" className="btn ghost small" onClick={() => setRows((rs) => (rs.length > 2 ? rs.filter((_, j) => j !== i) : rs))} aria-label={t("Remove line")}>✕</button></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2}><strong>{t("Totals")}</strong></td>
              <td className="num"><strong>{fmt(d)}</strong></td>
              <td className="num"><strong>{fmt(c)}</strong></td>
              <td colSpan={dimensions.length + 2}>{d === c ? <span className="badge ok">{t("Balanced")}</span> : <span className="badge warn">{t("Out by {amount}", { amount: fmt(Math.abs(d - c)) })}</span>}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p><button type="button" className="btn ghost small" style={{ marginLeft: 0 }} onClick={() => setRows((rs) => [...rs, blank()])}>{t("+ Add line")}</button></p>
    </div>
  );
}
