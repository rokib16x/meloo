"use client";

import { useActionState } from "react";
import type { Result } from "../../ui/result";
import { acceptQuoteAction } from "./actions";

export function AcceptForm({ token, extras }: { token: string; extras: { id: string; label: string }[] }) {
  const [state, run, pending] = useActionState<Result, FormData>(acceptQuoteAction, undefined);
  return (
    <form action={run} className="form card no-print">
      <input type="hidden" name="token" value={token} />
      {extras.length > 0 && (
        <fieldset>
          <legend>Optional extras: tick the ones you want</legend>
          <div className="checks">{extras.map((e) => <label key={e.id}><input type="checkbox" name="extra" value={e.id} /> {e.label}</label>)}</div>
        </fieldset>
      )}
      <label>Your full name<input name="name" required minLength={2} autoComplete="name" /></label>
      <p className="muted">By typing your name and pressing Accept you agree to this quote.</p>
      <div><button className="btn" type="submit" disabled={pending}>{pending ? "Saving…" : "Accept this quote"}</button></div>
      {state && <p role="status" className={`badge ${state.ok ? "ok" : "bad"} msg`}>{state.message}</p>}
    </form>
  );
}
