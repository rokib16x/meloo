"use client";

import { useActionState, useState } from "react";
import { useT } from "@/i18n/client";
import { loginAction, secondFactorAction, type LoginState } from "./actions";

export interface DemoHint {
  company: string;
  password: string;
  accounts: { email: string; label: string }[];
}

export function LoginForm({ demo }: { demo?: DemoHint }) {
  const t = useT();
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, undefined);
  const [code, codeAction, codePending] = useActionState<LoginState, FormData>(secondFactorAction, undefined);
  const [v, setV] = useState({ company: "", email: "", password: "" });
  const challenge = code?.challenge ?? state?.challenge;
  const bind = (k: keyof typeof v) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value }) });
  if (challenge) {
    return (
      <form action={codeAction} className="card form" noValidate>
        <input type="hidden" name="challenge" value={challenge} />
        <p>{t("Open your authenticator app and enter the 6-digit code for Meloo. Lost your phone? Use one of your recovery codes instead.")}</p>
        <label>{t("Code")}<input name="code" inputMode="numeric" autoComplete="one-time-code" autoFocus required /></label>
        {code?.error && <p role="alert" className="badge bad msg">{code.error}</p>}
        <button className="btn" type="submit" disabled={codePending}>{codePending ? t("Checking…") : t("Sign in")}</button>
      </form>
    );
  }
  return (
    <>
      <form action={action} className="card form" noValidate>
        <label>
          {t("Company")}
          <input name="company" autoComplete="organization" autoCapitalize="none" spellCheck={false} required {...bind("company")} />
        </label>
        <label>
          {t("Email")}
          <input name="email" type="email" autoComplete="username" required {...bind("email")} />
        </label>
        <label>
          {t("Password")}
          <input name="password" type="password" autoComplete="current-password" required {...bind("password")} />
        </label>
        {state?.error && <p role="alert" className="badge bad msg">{state.error}</p>}
        <button className="btn" type="submit" disabled={pending}>{pending ? t("Signing in…") : t("Sign in")}</button>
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
