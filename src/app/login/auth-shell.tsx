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
        <div className="land-end"><LanguageSwitch /></div>
      </header>
      <main className="auth-main">
        <section className="auth-sheet">
          <h1>{title}</h1>
          {lead && <p className="auth-lead">{lead}</p>}
          {children}
        </section>
        <aside className="auth-side" aria-hidden="true">
          <div className="auth-pile">
            {PILE.map((n, i) => <span key={n} style={{ ["--i" as string]: i }}><AppIcon name={n} size={84} /></span>)}
          </div>
          <p>{t("One company, one set of records, every app.")}</p>
        </aside>
      </main>
      <footer className="land-foot"><span>Meloo</span><Link href="/">{t("Back to the front page")}</Link></footer>
    </div>
  );
}
