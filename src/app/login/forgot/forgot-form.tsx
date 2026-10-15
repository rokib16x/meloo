"use client";

import { useActionState } from "react";
import { forgotAction, type ForgotState } from "./actions";

export function ForgotForm({ devHint }: { devHint: boolean }) {
  const [state, action, pending] = useActionState<ForgotState, FormData>(forgotAction, undefined);
  if (state?.sent) {
    return (
      <div className="card" role="status">
        <h3>Check your email</h3>
        <p>If that account exists, a reset link is on its way. It works once and expires in an hour.</p>
        {devHint && <p className="muted">Local development: no email is sent. Look in Settings → Outbox, or run <code>npm run meloo -- outbox list --tenant &lt;company&gt;</code>.</p>}
      </div>
    );
  }
  return (
    <form action={action} className="card form" noValidate>
      <label>Company<input name="company" autoComplete="organization" autoCapitalize="none" spellCheck={false} required /></label>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      {state?.error && <p role="alert" className="badge bad msg">{state.error}</p>}
      <button className="btn" type="submit" disabled={pending}>{pending ? "Sending…" : "Send reset link"}</button>
    </form>
  );
}
