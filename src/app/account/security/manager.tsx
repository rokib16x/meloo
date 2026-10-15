"use client";

import { useState, useTransition } from "react";
import { useT } from "@/i18n/client";
import { confirmAction, disableAction, regenerateAction, startAction } from "./actions";

type Enrollment = { secret: string; uri: string; qrSvg: string };

function Codes({ codes }: { codes: string[] }) {
  const t = useT();
  return (
    <div className="card" role="status">
      <h3>{t("Your recovery codes")}</h3>
      <p>{t("Keep these somewhere safe. Each one signs you in once if you lose your phone. They are shown only now.")}</p>
      <ul className="mono" style={{ columns: 2, listStyle: "none", padding: 0 }}>{codes.map((c) => <li key={c}>{c}</li>)}</ul>
    </div>
  );
}

export function SecurityManager({ enabled, recoveryLeft }: { enabled: boolean; recoveryLeft: number }) {
  const t = useT();
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [msg, setMsg] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [pending, start] = useTransition();

  if (codes) return <><Codes codes={codes} /><p><a className="btn" href="/account/security">{t("Done")}</a></p></>;

  if (!enabled && !enrollment) {
    return (
      <div className="card">
        <p>{t("Add a second step to signing in: a 6-digit code from an authenticator app on your phone.")}</p>
        <button className="btn" type="button" disabled={pending} onClick={() => start(async () => { const r = await startAction(); if (r.ok) setEnrollment(r.enrollment); else setMsg(r.message); })}>{t("Set up two-factor")}</button>
        {msg && <p role="alert" className="badge bad msg">{msg}</p>}
      </div>
    );
  }

  if (!enabled && enrollment) {
    return (
      <div className="card form">
        <p>{t("1. Scan this with your authenticator app (Google Authenticator, Authy, 1Password…).")}</p>
        <div dangerouslySetInnerHTML={{ __html: enrollment.qrSvg }} style={{ width: 192, background: "#fff", padding: 6, borderRadius: 8 }} />
        <p className="muted">{t("Or enter this key by hand:")} <span className="mono">{enrollment.secret}</span></p>
        <p>{t("2. Enter the 6-digit code it shows.")}</p>
        <label>{t("Code")}<input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" /></label>
        {msg && <p role="alert" className="badge bad msg">{msg}</p>}
        <button className="btn" type="button" disabled={pending} onClick={() => start(async () => { const r = await confirmAction(code); if (r.ok) setCodes(r.recoveryCodes); else setMsg(r.message); })}>{t("Turn on")}</button>
      </div>
    );
  }

  return (
    <div className="grid">
      <div className="card form">
        <h3><span className="badge ok">{t("Yes")}</span> {t("Two-factor sign-in")}</h3>
        <p className="muted">{t("{n} recovery code(s) left.", { n: recoveryLeft })}</p>
        <label>{t("A current code (or a recovery code)")}<input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" /></label>
        <button className="btn ghost" type="button" disabled={pending || !code} onClick={() => start(async () => { const r = await regenerateAction(code); if (r.ok) setCodes(r.recoveryCodes); else setMsg(r.message); })}>{t("Make new recovery codes")}</button>
      </div>
      <div className="card form">
        <h3>{t("Turn it off")}</h3>
        <label>{t("Your password")}<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
        <button className="btn ghost" type="button" disabled={pending || !code || !password} onClick={() => start(async () => { const r = await disableAction(password, code); setMsg(r.message); if (r.ok) location.reload(); })}>{t("Turn off two-factor")}</button>
        {msg && <p role="status" className="badge msg">{msg}</p>}
      </div>
    </div>
  );
}
