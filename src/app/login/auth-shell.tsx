import Link from "next/link";
import { getT } from "@/i18n/server";
import { LanguageSwitch } from "../ui/language-switch";
import { AppIcon } from "../ui/icons";

const PILE = ["sales", "pos", "accounting", "inventory", "restaurant", "billing", "purchase", "pharmacy", "contacts"];

/** The frame around sign-in, password reset and the like: the same header, desk and paper as the front page, with the app icons on the side. */
export async function AuthShell({ title, lead, children }: { title: string; lead?: string; children: React.ReactNode }) {
  const t = await getT();
  return (
    <div className="land auth">
      <header className="land-nav">
        <Link href="/" className="land-brand" aria-label="Meloo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/meloo-lockup.svg" alt="Meloo" />
        </Link>
        <div className="land-end">
          <Link href="/" className="auth-back">{t("Back to the front page")}</Link>
          <LanguageSwitch />
        </div>
      </header>
      <main className="auth-main">
        <section className="auth-sheet">
          <h1>{title}</h1>
          {lead && <p className="auth-lead">{lead}</p>}
          {children}
        </section>
        <aside className="auth-stage" aria-hidden="true">
          <div className="auth-pile">
            {PILE.map((n, i) => <span key={n} style={{ ["--i" as string]: i }}><AppIcon name={n} size={76} /></span>)}
          </div>
          <p className="auth-tag">{t("One company, one set of records, every app.")}</p>
          <article className="paper auth-paper">
            <h2>{t("Journal entry")} POS/2026-00117</h2>
            <table>
              <thead><tr><th>{t("Account")}</th><th>{t("Debit")}</th><th>{t("Credit")}</th></tr></thead>
              <tbody>
                <tr><td>1000 {t("Cash in hand")}</td><td>736.00</td><td></td></tr>
                <tr><td>4000 {t("Sales of goods")}</td><td></td><td>640.00</td></tr>
                <tr><td>2100 {t("VAT payable")}</td><td></td><td>96.00</td></tr>
              </tbody>
              <tfoot><tr><td>{t("Total")}</td><td>736.00</td><td>736.00</td></tr></tfoot>
            </table>
            <span className="stamp" aria-hidden="true">{t("Posted")}</span>
          </article>
        </aside>
      </main>
    </div>
  );
}

/** The same header and desk without the sheet and side stage, for pages that need the whole width (sign-up). */
export async function AuthShellFrame({ children }: { children: React.ReactNode }) {
  const t = await getT();
  return (
    <div className="land auth">
      <header className="land-nav">
        <Link href="/" className="land-brand" aria-label="Meloo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/meloo-lockup.svg" alt="Meloo" />
        </Link>
        <div className="land-end">
          <Link href="/login" className="auth-back">{t("Sign in")}</Link>
          <LanguageSwitch />
        </div>
      </header>
      <main className="su-main">{children}</main>
    </div>
  );
}
