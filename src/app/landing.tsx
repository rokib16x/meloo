import Link from "next/link";
import { BUNDLES } from "../bundles";
import { getT } from "@/i18n/server";
import { AppIcon } from "./ui/icons";
import { LanguageSwitch } from "./ui/language-switch";

/** The apps, grouped by what they are for. Each line says what the app does in a few words. */
const LANES: { title: string; blurb: string; color: string; apps: { icon: string; name: string; text: string }[] }[] = [
  {
    title: "Sell", blurb: "From the first quote to the last receipt.", color: "#ff6b57",
    apps: [
      { icon: "sales", name: "Sales", text: "Quotes, templates and orders." },
      { icon: "pos", name: "Point of sale", text: "A fast till that works offline." },
      { icon: "restaurant", name: "Restaurant", text: "Tables, tabs and kitchen tickets." },
      { icon: "retail", name: "Retail", text: "Barcodes, price lists, gift cards." },
      { icon: "pharmacy", name: "Pharmacy", text: "Batches, expiry and prescriptions." },
      { icon: "chain", name: "Chain", text: "Many outlets, one menu." },
    ],
  },
  {
    title: "Stock and buy", blurb: "Know what you have and where it is.", color: "#5b4bdb",
    apps: [
      { icon: "catalog", name: "Products", text: "Variants, units, serial numbers." },
      { icon: "inventory", name: "Inventory", text: "Batches, counts, reorder points." },
      { icon: "purchase", name: "Purchasing", text: "Orders, price requests, receipts." },
      { icon: "imports", name: "Imports", text: "Letters of credit and landed cost." },
      { icon: "coldstorage", name: "Cold storage", text: "Rented space billed by weight." },
      { icon: "fleet", name: "Fleet", text: "Vans, trips and crew pay." },
    ],
  },
  {
    title: "Money and control", blurb: "Every figure traces back to a document.", color: "#0f8f6f",
    apps: [
      { icon: "billing", name: "Invoicing", text: "Invoices, payments, reminders." },
      { icon: "accounting", name: "Accounting", text: "Ledger, currencies, bank matching." },
      { icon: "contacts", name: "Contacts", text: "Customers, suppliers, portal." },
      { icon: "assets", name: "Assets", text: "Depreciation done for you." },
      { icon: "approvals", name: "Approvals", text: "Big amounts need a second pair of eyes." },
      { icon: "coldchain", name: "Cold chain reports", text: "Profit per van, per room, per line." },
    ],
  },
];

/** The front page people see before they sign in: one idea, shown working, then the apps and the kinds of business. */
export async function Landing() {
  const t = await getT();
  return (
    <div className="land">
      <div className="land-hero-wrap">
        <header className="land-nav">
          <Link href="/" className="land-brand" aria-label="Meloo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/meloo-lockup-white.svg" alt="Meloo" />
          </Link>
          <nav aria-label={t("Sections")}>
            <a href="#apps">{t("Apps")}</a>
            <a href="#industries">{t("Industries")}</a>
            <a href="#why">{t("Why Meloo")}</a>
          </nav>
          <div className="land-end">
            <LanguageSwitch />
            <Link href="/login" className="land-link">{t("Sign in")}</Link>
          </div>
        </header>

        <section className="land-hero">
          <div>
            <p className="land-eyebrow">{t("Business software for shops, kitchens, pharmacies and studios")}</p>
            <h1>{t("One sale.")} <em>{t("Every record updated.")}</em></h1>
            <p className="land-lede">{t("Ring up a sale and the stock, the books and the customer's account follow in the same moment. No copying between systems, nothing to reconcile at night.")}</p>
            <div className="land-actions">
              <Link href="/login" className="btn lg land-cta">{t("Open Meloo")}</Link>
              <a href="#apps" className="btn lg land-ghost">{t("See what is inside")}</a>
            </div>
            <div className="land-facts">
              <div><strong>20+</strong><span>{t("apps that share one set of records")}</span></div>
              <div><strong>8</strong><span>{t("ready-made kinds of business")}</span></div>
              <div><strong>EN · বাং</strong><span>{t("every screen in both languages")}</span></div>
            </div>
          </div>

          <div className="flow" aria-label={t("What happens when you sell something")}>
            <div className="flow-card">
              <small>{t("Sale R-00042")}</small>
              <div className="flow-row"><span>2 × {t("Cola")}</span><b>160.00</b></div>
              <div className="flow-row"><span>1 × {t("Chicken wings")}</span><b>480.00</b></div>
              <div className="flow-row total"><span>{t("Paid in cash")}</span><b>736.00</b></div>
            </div>
            <div className="flow-card">
              <small>{t("Stock")}</small>
              <div className="flow-row"><span>{t("Cola")}</span><b>−2</b></div>
              <div className="flow-row"><span>{t("Chicken wings")}</span><b>−1</b></div>
              <span className="flow-ok">✓ {t("Taken from the oldest batch first")}</span>
            </div>
            <div className="flow-card">
              <small>{t("Books")}</small>
              <div className="flow-row"><span>{t("Cash")}</span><b>+736.00</b></div>
              <div className="flow-row"><span>{t("Sales and VAT")}</span><b>−736.00</b></div>
              <span className="flow-ok">✓ {t("Balanced and posted")}</span>
            </div>
          </div>
        </section>
      </div>

      <section className="land-section" id="apps">
        <p className="land-kicker">{t("The apps")}</p>
        <h2 className="land-h2">{t("Switch on the ones you need")}</h2>
        <p className="land-sub">{t("Each app does one job well and shares its records with the others. Leave the rest off; add them when you grow.")}</p>
        <div className="lanes">
          {LANES.map((lane) => (
            <article key={lane.title} className="lane" style={{ ["--lane" as string]: lane.color }}>
              <h3>{t(lane.title)}</h3>
              <p>{t(lane.blurb)}</p>
              <ul>
                {lane.apps.map((a) => (
                  <li key={a.icon}>
                    <AppIcon name={a.icon} size={40} />
                    <div><strong>{t(a.name)}</strong><span>{t(a.text)}</span></div>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <section className="land-section" id="industries">
        <p className="land-kicker">{t("Industries")}</p>
        <h2 className="land-h2">{t("Set up for the way you work")}</h2>
        <p className="land-sub">{t("Pick your kind of business and Meloo switches on the right apps and roles, with sample data if you like.")}</p>
        <div className="rows">
          {BUNDLES.map((b, i) => (
            <Link href="/login" key={b.id} className="row">
              <span className="no">{String(i + 1).padStart(2, "0")}</span>
              <h3>{t(b.label)}</h3>
              <p>{t(b.tagline)}</p>
              <span className="arrow" aria-hidden="true">→</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="land-section" id="why">
        <p className="land-kicker">{t("Why Meloo")}</p>
        <h2 className="land-h2">{t("Built to be trusted with the books")}</h2>
        <p className="land-sub">{t("Boring in the right places.")}</p>
        <div className="land-why">
          <div className="why"><h3>{t("Everything connects")}</h3><p>{t("A sale updates stock, the books and the customer's account in one step. No copying between systems.")}</p></div>
          <div className="why"><h3>{t("Your company's data stays yours")}</h3><p>{t("Every company is walled off in the database itself, every change is logged, and who may see what is yours to set.")}</p></div>
          <div className="why"><h3>{t("Works in English and Bangla")}</h3><p>{t("Every screen is in both languages, with the till working even when the internet drops.")}</p></div>
        </div>
      </section>

      <section className="land-band">
        <h2>{t("Start with one app. Grow into the rest.")}</h2>
        <p>{t("Sign in to your company, or ask your administrator for an invitation.")}</p>
        <Link href="/login" className="btn lg land-cta">{t("Open Meloo")}</Link>
      </section>
      <footer className="land-foot"><span>© Meloo</span><Link href="/login">{t("Sign in")}</Link></footer>
    </div>
  );
}
