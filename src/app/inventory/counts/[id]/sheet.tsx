"use client";

import { useActionState } from "react";
import type { Result } from "../../../ui/result";
import { saveCountsAction } from "../../actions";

interface Line { id: string; label: string; uom: string; expected: string; counted: string; applied: boolean }

/** The count sheet: expected beside counted, with the difference worked out as you type. */
export function SubmitCount({ id, open, canApply, lines, products }: { id: string; open: boolean; canApply: boolean; lines: Line[]; products: { id: string; name: string }[] }) {
  const [state, run, pending] = useActionState<Result, FormData>(saveCountsAction, undefined);
  return (
    <form action={run} className="form">
      <input type="hidden" name="id" value={id} />
      <div className="scroll"><table className="data">
        <thead><tr><th>Product</th><th style={{ textAlign: "right" }}>Books say</th><th style={{ textAlign: "right" }}>Counted</th></tr></thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id}>
              <td>{l.label}</td>
              <td className="num" style={{ textAlign: "right" }}>{l.expected} {l.uom}</td>
              <td style={{ textAlign: "right" }}>{open && !l.applied ? <input name={`line_${l.id}`} defaultValue={l.counted} inputMode="decimal" aria-label={`Counted ${l.label}`} style={{ width: 100, textAlign: "right" }} /> : <span className="num">{l.counted}</span>}</td>
            </tr>
          ))}
          {lines.length === 0 && <tr><td colSpan={3} className="muted">Nothing is on the books here. Add what you find below.</td></tr>}
        </tbody>
      </table></div>
      {open && (
        <>
          <fieldset><legend>Found something that is not on the sheet?</legend>
            <label>Product<select name="newProductId"><option value="">—</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Counted<input name="newCounted" inputMode="decimal" /></label>
          </fieldset>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn ghost" type="submit" disabled={pending}>Save counts</button>
            {canApply && <button className="btn" type="submit" name="apply" value="yes" disabled={pending}>Save and apply to stock</button>}
          </div>
        </>
      )}
      {state && <p role="status" className={`badge ${state.ok ? "ok" : "bad"} msg`}>{state.message}</p>}
    </form>
  );
}
