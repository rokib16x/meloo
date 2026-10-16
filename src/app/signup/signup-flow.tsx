"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { LOCALES } from "@/i18n";
import { useLocale, useT } from "@/i18n/client";
import { AppIcon } from "../ui/icons";
import { checkSlugAction, confirmSignupAction, startSignupAction, type SignupState } from "./actions";
import { iconFor } from "./apps";

export interface PickerApp { name: string; label: string; icon: string; needs: string[] }
interface Bundle { id: string; label: string; tagline: string; icon: string; modules: string[]; hasDemo: boolean }

const SIZES: [string, string][] = [["1-5", "1 - 5 employees"], ["6-20", "6 - 20 employees"], ["21-50", "21 - 50 employees"], ["51-250", "51 - 250 employees"], ["251+", "More than 250 employees"]];
const INTERESTS: [string, string][] = [["own", "Use it in my own company"], ["services", "Set it up for other companies"], ["learning", "Learn or teach"]];

/** A company code from a name, the same rule as the server's. */
const slugify = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "");

export function SignupFlow({ groups, bundles, labels, countries, dev, lead }: {
  groups: { title: string; apps: PickerApp[] }[];
  bundles: Bundle[];
  labels: Record<string, string>;
  countries: string[];
  dev: boolean;
  lead: string;
}) {
  const t = useT();
  const locale = useLocale();
  const [step, setStep] = useState<1 | 2>(1);
  const [picked, setPicked] = useState<string[]>([]);
  const [bundleId, setBundleId] = useState<string | null>(null);
  const [v, setV] = useState({ name: "", company: "", slug: "", email: "", password: "", again: "", country: "Bangladesh", language: locale, size: "1-5", interest: "own" });
  const [slugTouched, setSlugTouched] = useState(false);
  const [slugNote, setSlugNote] = useState<{ ok: boolean; message: string } | null>(null);
  const [started, start, starting] = useActionState<SignupState, FormData>(startSignupAction, undefined);
  const [confirmed, confirm, confirming] = useActionState<SignupState, FormData>(confirmSignupAction, undefined);
  const [leftCode, setLeftCode] = useState<SignupState>(undefined);
  const byName = new Map(groups.flatMap((g) => g.apps).map((a) => [a.name, a] as const));
  const bundle = bundles.find((b) => b.id === bundleId);

  // The code step shows once a request was accepted, until the person goes back to change their details.
  const codeState = confirmed?.id ? confirmed : started;
  const codeStep = !!codeState?.id && !codeState.gone && leftCode !== started;

  const toggle = (name: string) => {
    setBundleId(null);
    setPicked((p) => (p.includes(name) ? p.filter((x) => x !== name) : [...p, name]));
  };
  const chooseBundle = (b: Bundle) => {
    if (bundleId === b.id) { setBundleId(null); setPicked([]); return; }
    setBundleId(b.id);
    setPicked(b.modules);
  };
  // Everything that comes along with the choice, minus what was chosen: shown so nothing is switched on by surprise.
  const extra = [...new Set(picked.flatMap((n) => byName.get(n)?.needs ?? []))].filter((n) => !picked.includes(n));

  useEffect(() => {
    if (!slugTouched) setV((x) => ({ ...x, slug: slugify(x.company) }));
  }, [v.company, slugTouched]);
  const latestSlug = useRef("");
  useEffect(() => {
    latestSlug.current = v.slug;
    if (v.slug.length < 3) { setSlugNote(null); return; }
    const timer = setTimeout(async () => {
      const r = await checkSlugAction(v.slug);
      if (latestSlug.current === v.slug) setSlugNote(r);
    }, 400);
    return () => clearTimeout(timer);
  }, [v.slug]);

  const bind = (k: keyof typeof v) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value }) });

  const summary = (
    <aside className="su-side card-paper" aria-live="polite">
      <h2>{picked.length === 0 ? t("No app selected") : t("{n} selected", { n: picked.length })}</h2>
      {bundle && <p className="muted">{t("Business type: {label}", { label: t(bundle.label) })}</p>}
      <ul className="su-chosen">
        {picked.map((n) => <li key={n}><AppIcon name={iconFor(n)} size={24} />{t(labels[n] ?? n)}</li>)}
      </ul>
      {extra.length > 0 && <p className="muted su-extra">{t("Also switched on, because they are needed: {apps}", { apps: extra.map((n) => t(labels[n] ?? n)).join(", ") })}</p>}
      <p className="badge ok msg">{t("Free to start. No credit card.")}</p>
      {step === 1 && <button className="btn" type="button" disabled={picked.length === 0} onClick={() => setStep(2)}>{t("Continue")}</button>}
    </aside>
  );

  if (codeStep) {
    return (
      <section className="su-sheet" aria-labelledby="su-title">
        <h1 id="su-title" className="su-title">{t("Check your email")}</h1>
        <p className="auth-lead">{t("We sent a 6-digit code to {email}. Type it here to create your company.", { email: codeState!.email ?? "" })}</p>
        <form action={confirm} className="form su-form" noValidate>
          <input type="hidden" name="id" value={codeState!.id} />
          <label>{t("Code")}<input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} autoFocus required /></label>
          {dev && started?.devCode && <p className="badge info msg">{t("Development only: no mail server is set up, so the code is {code}.", { code: started.devCode })}</p>}
          {confirmed?.error && <p role="alert" className="badge bad msg">{confirmed.error}</p>}
          <div className="su-actions">
            <button className="btn" type="submit" disabled={confirming}>{confirming ? t("Setting up your company…") : t("Create my company")}</button>
            <button className="btn ghost" type="button" onClick={() => setLeftCode(started)}>{t("Change my details")}</button>
          </div>
        </form>
      </section>
    );
  }

  if (step === 1) {
    return (
      <>
        <div className="su-head">
          <h1 className="su-title">{t("Choose your apps")}</h1>
          <p className="auth-lead">{lead}</p>
        </div>
        <div className="su-layout">
          <div>
            <h2 className="su-group">{t("Start from a kind of business")}</h2>
            <div className="su-grid">
              {bundles.map((b) => (
                <button key={b.id} type="button" role="checkbox" aria-checked={bundleId === b.id} className={`su-card${bundleId === b.id ? " on" : ""}`} onClick={() => chooseBundle(b)}>
                  <AppIcon name={b.icon} size={34} />
                  <span><strong>{t(b.label)}</strong><small>{t(b.tagline)}</small></span>
                </button>
              ))}
            </div>
            {groups.map((g) => (
              <section key={g.title}>
                <h2 className="su-group">{t(g.title)}</h2>
                <div className="su-grid">
                  {g.apps.map((a) => {
                    const on = picked.includes(a.name);
                    return (
                      <button key={a.name} type="button" role="checkbox" aria-checked={on} className={`su-card${on ? " on" : ""}`} onClick={() => toggle(a.name)}>
                        <AppIcon name={a.icon} size={34} />
                        <span><strong>{t(a.label)}</strong>{a.needs.length > 0 && <small>{t("Also needs: {apps}", { apps: a.needs.map((n) => t(labels[n] ?? n)).join(", ") })}</small>}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
          {summary}
        </div>
      </>
    );
  }

  return (
    <>
      <div className="su-head">
        <h1 className="su-title">{t("Get started")}</h1>
        <p className="auth-lead">{lead}</p>
      </div>
      <div className="su-strip">
        <ul className="su-chosen row">{picked.slice(0, 8).map((n) => <li key={n}><AppIcon name={iconFor(n)} size={26} />{t(labels[n] ?? n)}</li>)}{picked.length > 8 && <li className="muted">{t("+{n} more", { n: picked.length - 8 })}</li>}</ul>
        <button type="button" className="btn ghost" onClick={() => setStep(1)}>{t("Change apps selection")}</button>
      </div>
      <form action={start} className="form su-form su-sheet" noValidate>
        {bundleId && <input type="hidden" name="bundle" value={bundleId} />}
        {!bundleId && picked.map((n) => <input key={n} type="hidden" name="app" value={n} />)}
        <label>{t("Your name")}<input name="name" autoComplete="name" required {...bind("name")} /></label>
        <label>{t("Company name")}<input name="company" autoComplete="organization" required {...bind("company")} /></label>
        <label>
          {t("Company code")}
          <input name="slug" autoCapitalize="none" spellCheck={false} required value={v.slug} onChange={(e) => { setSlugTouched(true); setV({ ...v, slug: e.target.value.toLowerCase() }); }} />
          <span className={`muted su-note${slugNote ? (slugNote.ok ? " ok" : " bad") : ""}`}>{slugNote ? slugNote.message : t("You type this with your email and password when you sign in.")}</span>
        </label>
        <label>{t("Work email")}<input name="email" type="email" autoComplete="email" required {...bind("email")} /></label>
        <div className="su-two">
          <label>{t("Password")}<input name="password" type="password" autoComplete="new-password" minLength={10} required {...bind("password")} /></label>
          <label>{t("Password again")}<input name="again" type="password" autoComplete="new-password" required {...bind("again")} /></label>
        </div>
        <p className="muted su-note">{t("At least 10 characters.")}</p>
        <div className="su-two">
          <label>{t("Country")}<select name="country" {...bind("country")}>{countries.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
          <label>{t("Language")}<select name="language" {...bind("language")}>{LOCALES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</select></label>
        </div>
        <div className="su-two">
          <label>{t("Company size")}<select name="size" {...bind("size")}>{SIZES.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></label>
          <label>{t("Primary interest")}<select name="interest" {...bind("interest")}>{INTERESTS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></label>
        </div>
        {bundle?.hasDemo && <label className="checks"><span><input type="checkbox" name="demo" defaultChecked /> {t("Add sample data so the screens are not empty")}</span></label>}
        {(started?.error ?? (confirmed?.gone ? confirmed.error : undefined)) && <p role="alert" className="badge bad msg">{started?.error ?? confirmed?.error}</p>}
        <p className="muted su-note">{t("We email you a code to confirm the address. Nothing is created until you enter it.")}</p>
        <div className="su-actions">
          <button className="btn" type="submit" disabled={starting}>{starting ? t("Sending the code…") : t("Start now")}</button>
        </div>
      </form>
    </>
  );
}
