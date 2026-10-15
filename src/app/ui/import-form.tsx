"use client";

import { useActionState } from "react";

type State = { created: number; errors: string[]; fatal?: undefined } | { fatal: string; created?: undefined; errors?: undefined } | undefined;

/** Upload a CSV file and show how many rows were created and which lines failed. */
export function ImportForm({ action, columns, hidden = {} }: { action: (prev: State, form: FormData) => Promise<State>; columns: string; hidden?: Record<string, string> }) {
  const [state, run, pending] = useActionState<State, FormData>(action, undefined);
  return (
    <form action={run} className="form">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label>
        CSV file
        <input type="file" name="file" accept=".csv,text/csv" required />
        <span className="muted">First row is the column names: {columns}</span>
      </label>
      <div><button className="btn" type="submit" disabled={pending}>{pending ? "Importing…" : "Import"}</button></div>
      {state?.fatal && <p role="status" className="badge bad msg">{state.fatal}</p>}
      {state && !state.fatal && (() => { const errs = state.errors ?? []; return (
        <div role="status">
          <p className="badge ok msg">{state.created} created{errs.length ? `, ${errs.length} skipped` : ""}.</p>
          {errs.length > 0 && <ul>{errs.slice(0, 50).map((e) => <li key={e}>{e}</li>)}</ul>}
        </div>
      ); })()}
    </form>
  );
}
