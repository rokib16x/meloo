"use client";

import { useActionState, useState } from "react";
import { loginAction, type LoginState } from "./actions";

export interface DemoHint {
  company: string;
  password: string;
  accounts: { email: string; label: string }[];
}

export function LoginForm({ demo }: { demo?: DemoHint }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, undefined);
  const [v, setV] = useState({ company: "", email: "", password: "" });
  const bind = (k: keyof typeof v) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value }) });
  return (
    <>
      <form action={action} className="card form" noValidate>
        <label>
          Company
          <input name="company" autoComplete="organization" autoCapitalize="none" spellCheck={false} required {...bind("company")} />
        </label>
        <label>
          Email
          <input name="email" type="email" autoComplete="username" required {...bind("email")} />
        </label>
        <label>
          Password
          <input name="password" type="password" autoComplete="current-password" required {...bind("password")} />
        </label>
        {state?.error && <p role="alert" className="badge bad msg">{state.error}</p>}
        <button className="btn" type="submit" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
      </form>
      {demo && (
        <div className="card demo-hint">
          <h3>Local demo</h3>
          <p className="muted">Made by <code>npm run seed:dev</code>. Pick a person to fill the form, then press Sign in.</p>
          <div className="chips">
            {demo.accounts.map((a) => (
              <button key={a.email} type="button" className="btn ghost small" style={{ marginLeft: 0 }} onClick={() => setV({ company: demo.company, email: a.email, password: demo.password })}>
                {a.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
