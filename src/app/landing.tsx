import Link from "next/link";
import { BUNDLES } from "../bundles";
import { getT } from "@/i18n/server";
import { LanguageSwitch } from "./ui/language-switch";
import { AppIcon } from "./ui/icons";

/** What the apps cover, grouped the way a shop thinks about its day. Each line says what the app is for. */
const ICON: Record<string, string> = {"Sales": "sales", "Point of sale": "pos", "Restaurant": "restaurant", "Retail": "retail", "Pharmacy": "pharmacy", "Chain": "chain", "Products": "catalog", "Inventory": "inventory", "Purchasing": "purchase", "Imports": "imports", "Cold storage": "coldstorage", "Fleet": "fleet", "Invoicing": "billing", "Accounting": "accounting", "Contacts": "contacts", "Assets": "assets", "Approvals": "approvals", "Cold chain reports": "coldchain"};
const INDEX: { title: string; apps: [string, string][] }[] = [
  {
    title: "Selling",
    apps: [
      ["Sales", "Quotes, templates and orders"],
      ["Point of sale", "A till that keeps working offline"],
      ["Restaurant", "Tables, tabs and kitchen tickets"],
      ["Retail", "Barcodes, price lists, gift cards"],
      ["Pharmacy", "Batches, expiry and prescriptions"],
      ["Chain", "Many outlets from one menu"],
    ],
  },
  {
    title: "Stock and buying",
    apps: [
      ["Products", "Variants, units, serial numbers"],
      ["Inventory", "Batches, counts, reorder points"],
      ["Purchasing", "Orders, price requests, receipts"],
      ["Imports", "Letters of credit and landed cost"],
      ["Cold storage", "Rented space billed by weight"],
      ["Fleet", "Vans, trips and crew pay"],
    ],
  },
  {
    title: "Money",
    apps: [
      ["Invoicing", "Invoices, payments, reminders"],
      ["Accounting", "Ledger, currencies, bank matching"],
      ["Contacts", "Customers, suppliers, portal"],
      ["Assets", "Depreciation worked out for you"],
      ["Approvals", "A second person for big amounts"],
      ["Cold chain reports", "Profit per van, room and line"],
    ],
  },
];

/** Things the system does on purpose, stated as plainly as they are true. */
const DETAILS: [string, string][] = [
  ["Exact money", "Amounts are kept as exact decimals and added up in the database, never in the browser, so a total is the same wherever you see it."],
  ["Mistakes are reversed, not erased", "A posted entry cannot be edited. You reverse it with a new entry, and both stay on the record."],
  ["Companies are separated in the database", "Each company's rows are walled off by the database itself, not only by the application on top of it."],
  ["The till does not stop for the internet", "Sales rung up offline are kept on the device and sent when the connection returns. Each one is recorded once."],
  ["Every change has a name and a time", "Open any invoice, order, contact or product and see who did what to it, and when."],
  ["English and Bangla", "Every screen is in both languages. Numbers keep Western digits so a ledger is never ambiguous."],
];

/** The page people see before they sign in. It leads with the product's own paperwork instead of a slogan and a stock illustration. */
export async function Landing() {
  const t = await getT();
  return (
    <div className="land">
      <header className="land-nav">
        <Link href="/" className="land-brand" aria-label="Meloo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/meloo-lockup.svg" alt="Meloo" />
        </Link>
        <nav aria-label={t("Sections")}>
          <a href="#covers">{t("What it covers")}</a>
          <a href="#kinds">{t("Kinds of business")}</a>
          <a href="#details">{t("Details")}</a>
        </nav>
        <div className="land-end">
          <LanguageSwitch />
          <Link href="/login" className="land-signin">{t("Sign in")}</Link>
          <Link href="/signup" className="land-button">{t("Try it free")}</Link>
        </div>
      </header>

      <section className="land-hero">
        <div className="land-copy">
          <h1>{t("Sell it once. Meloo does the paperwork.")}</h1>
          <p>{t("Ring up a sale and the stock, the books and the customer's account are updated in the same step. These three pieces of paper are what that looks like, with real account codes.")}</p>
          <div className="land-actions">
            <Link href="/signup" className="land-button">{t("Try it free")}</Link>
            <Link href="/login" className="land-textlink">{t("Sign in to your company")}</Link>
            <a href="#covers" className="land-textlink">{t("See what it covers")}</a>
          </div>
        </div>

        <div className="desk" aria-label={t("A sale, the stock movement and the journal entry it creates")}>
          <article className="paper memo">
            <header><b>Meloo</b><span>{t("Gulshan outlet")}</span></header>
            <p className="meta">{t("Cash memo")} R-00042 · 16 Oct 2026 · 14:07</p>
            <dl>
              <div><dt>2 × {t("Cola 250 ml")}</dt><dd>160.00</dd></div>
              <div><dt>1 × {t("Chicken wings 1 kg")}</dt><dd>480.00</dd></div>
              <div className="sub"><dt>{t("VAT 15%")}</dt><dd>96.00</dd></div>
              <div className="total"><dt>{t("Total, paid in cash")}</dt><dd>736.00</dd></div>
            </dl>
          </article>

          <article className="paper stock">
            <h2>{t("Stock movement")}</h2>
            <table>
              <thead><tr><th>{t("Product")}</th><th>{t("Batch")}</th><th>{t("Qty")}</th></tr></thead>
              <tbody>
                <tr><td>{t("Cola 250 ml")}</td><td>B-0912</td><td>−2</td></tr>
                <tr><td>{t("Chicken wings 1 kg")}</td><td>B-0877</td><td>−1</td></tr>
              </tbody>
            </table>
            <p className="meta">{t("Each batch is the oldest one that has not expired.")}</p>
          </article>

          <article className="paper journal">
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
        </div>
      </section>

      <section className="land-block" id="covers">
        <h2>{t("What it covers")}</h2>
        <p className="land-intro">{t("Switch on the apps you need. They share one set of records, so nothing is typed twice.")}</p>
        <div className="index">
          {INDEX.map((g) => (
            <div key={g.title}>
              <h3>{t(g.title)}</h3>
              <ul>
                {g.apps.map(([name, text]) => (
                  <li key={name}><AppIcon name={ICON[name] ?? "apps"} size={52} /><span className="nm">{t(name)}</span><span className="what">{t(text)}</span></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="land-block split" id="kinds">
        <div>
          <h2>{t("Kinds of business")}</h2>
          <p className="land-intro">{t("Choose yours and Meloo switches on the right apps and roles, with sample data if you want it.")}</p>
        </div>
        <div className="kinds">
          {BUNDLES.map((b) => (
            <article key={b.id}>
              <h3>{t(b.label)}</h3>
              <p>{t(b.description)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="land-block" id="details">
        <h2>{t("Details we care about")}</h2>
        <dl className="details">
          {DETAILS.map(([head, text]) => (
            <div key={head}><dt>{t(head)}</dt><dd>{t(text)}</dd></div>
          ))}
        </dl>
      </section>

      <section className="land-close">
        <p>{t("Already have a company here?")}</p>
        <Link href="/signup" className="land-button">{t("Try it free")}</Link>
            <Link href="/login" className="land-textlink">{t("Sign in to your company")}</Link>
      </section>
      <footer className="land-foot"><span>Meloo</span><span>{t("Business software for shops, kitchens, pharmacies and studios")}</span></footer>
    </div>
  );
}
