import Link from "next/link";
import { BUNDLES } from "../bundles";
import { getT } from "@/i18n/server";
import { AppIcon } from "./ui/icons";
import { LanguageSwitch } from "./ui/language-switch";

/** What the apps are called on the front page, in the order a business grows into them. */
const SHOWN = ["sales", "contacts", "catalog", "inventory", "purchase", "billing", "accounting", "pos", "restaurant", "retail", "pharmacy", "chain", "interior", "coldstorage", "fleet", "imports", "assets", "approvals", "coldchain", "settings"];
const LABEL: Record<string, string> = {
  sales: "Sales", contacts: "Contacts", catalog: "Products", inventory: "Inventory", purchase: "Purchasing", billing: "Invoicing", accounting: "Accounting", pos: "Point of sale",
  restaurant: "Restaurant", retail: "Retail", pharmacy: "Pharmacy", chain: "Chain", interior: "Interior projects", coldstorage: "Cold storage", fleet: "Fleet", imports: "Imports",
  assets: "Assets", approvals: "Approvals", coldchain: "Cold chain reports", settings: "Settings",
};

/** The front page people see before they sign in: a clear promise, the apps, the kinds of business it is set up for. */
export async function Landing() {
  const t = await getT();
  return (
    <div className="land">
      <header className="land-nav">
        <Link href="/" className="land-brand" aria-label="Meloo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/meloo-lockup.svg" alt="Meloo" height={28} />
        </Link>
        <nav aria-label={t("Sections")}>
          <a href="#apps">{t("Apps")}</a>
          <a href="#industries">{t("Industries")}</a>
          <a href="#why">{t("Why Meloo")}</a>
        </nav>
        <div className="land-end">
          <LanguageSwitch />
          <Link href="/login" className="land-link">{t("Sign in")}</Link>
          <Link href="/login" className="btn land-cta">{t("Open Meloo")}</Link>
        </div>
      </header>

      <section className="land-hero">
        <h1>
          {t("Your whole business,")} <mark>{t("on one platform.")}</mark>
        </h1>
        <p className="hand">
          {t("Simple, honest, and")} <span className="squiggle">{t("yours to run!")}</span>
        </p>
        <div className="land-actions">
          <Link href="/login" className="btn lg land-cta">{t("Sign in")}</Link>
          <a href="#apps" className="btn lg land-ghost">{t("See the apps")}</a>
        </div>
        <p className="hand note-arrow" aria-hidden="true">{t("Switch on only what you need")}<svg viewBox="0 0 80 60" width="56" height="42"><path d="M4 6C30 4 58 18 66 48M66 48l-12-6M66 48l4-13" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg></p>
      </section>

      <section className="land-curve" id="apps">
        <a className="land-pill" href="#industries"><span className="dot" />{t("New: customer portal, gift cards and foreign currencies")} <span aria-hidden="true">→</span></a>
        <h2 className="land-h2">{t("One app for each job. They all share the same records.")}</h2>
        <div className="land-apps">
          {SHOWN.map((k) => (
            <div key={k} className="land-app">
              <span className="land-app-icon"><AppIcon name={k} size={64} /></span>
              <span>{t(LABEL[k]!)}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="land-section" id="industries">
        <h2 className="land-h2">{t("Set up for the way you work")}</h2>
        <p className="land-sub">{t("Pick your kind of business and Meloo switches on the right apps and roles, with sample data if you like.")}</p>
        <div className="land-industries">
          {BUNDLES.map((b) => (
            <article key={b.id} className="land-industry">
              <AppIcon name={b.icon} size={44} />
              <h3>{t(b.label)}</h3>
              <p>{t(b.tagline)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="land-section land-why" id="why">
        <div>
          <h3>{t("Everything connects")}</h3>
          <p>{t("A sale updates stock, the books and the customer's account in one step. No copying between systems.")}</p>
        </div>
        <div>
          <h3>{t("Your company's data stays yours")}</h3>
          <p>{t("Every company is walled off in the database itself, every change is logged, and who may see what is yours to set.")}</p>
        </div>
        <div>
          <h3>{t("Works in English and Bangla")}</h3>
          <p>{t("Every screen is in both languages, with the till working even when the internet drops.")}</p>
        </div>
      </section>

      <footer className="land-foot">
        <span>© Meloo</span>
        <Link href="/login">{t("Sign in")}</Link>
      </footer>
    </div>
  );
}
