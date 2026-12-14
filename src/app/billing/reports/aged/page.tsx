import Link from "next/link";
import { agedBalances } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";
import { groupDigits } from "../../../ui/format";

export const dynamic = "force-dynamic";

export default async function AgedPage({ searchParams }: { searchParams: Promise<{ side?: string; on?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const kind = sp.side === "payable" ? "payable" : "receivable";
  const on = sp.on || new Date().toISOString().slice(0, 10);
  const r = await orNotFound(agedBalances(s, kind, on));
  const right = { textAlign: "right" } as const;
  const cols = ["current", "d1_30", "d31_60", "d61_90", "d90_plus", "unapplied", "total"] as const;
  // Each name opens the partner's open invoices or bills.
  const openHref = (name: string) => `/billing?type=${kind === "receivable" ? "customer" : "supplier"}&f=pay:unpaid&s=${encodeURIComponent(`partner:${name}`)}`;
  return (
    <main>
      <ControlPanel crumbs={[{ label: kind === "receivable" ? t("Aged receivable") : t("Aged payable") }]} />
      <form className="toolbar" action="/billing/reports/aged">
        <input type="hidden" name="side" value={kind} />
        <label>{t("As of")} <input type="date" name="on" defaultValue={on} /></label>
        <button className="btn ghost" type="submit">{t("Show")}</button>
        <Link href={`/billing/reports/aged?side=${kind === "receivable" ? "payable" : "receivable"}&on=${on}`}>{kind === "receivable" ? t("Aged payable") : t("Aged receivable")}</Link>
      </form>
      <p className="muted">{kind === "receivable" ? t("What each customer owes, by how late it is, in the company currency.") : t("What we owe each supplier, by how late it is, in the company currency.")}</p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{kind === "receivable" ? t("Customer") : t("Supplier")}</th><th style={right}>{t("Not due")}</th><th style={right}>{t("1–30 days late")}</th><th style={right}>31–60</th><th style={right}>61–90</th><th style={right}>{t("Over 90")}</th><th style={right}>{t("Unapplied payments and credits")}</th><th style={right}>{t("Total")}</th></tr></thead>
          <tbody>
            {r.rows.map((x) => (
              <tr key={x.party_id}><td><Link href={openHref(x.party_name)}>{x.party_name}</Link></td>{cols.map((c) => <td key={c} className="num" style={right}>{Number(x[c]) ? groupDigits(x[c]) : ""}</td>)}</tr>
            ))}
            {r.rows.length === 0 && <tr><td colSpan={8} className="muted">{t("Nothing outstanding.")}</td></tr>}
          </tbody>
          {r.rows.length > 0 && <tfoot><tr><td>{t("Total")}</td>{cols.map((c) => <td key={c} className="num" style={right}>{groupDigits(r.totals[c])}</td>)}</tr></tfoot>}
        </table>
      </div>
    </main>
  );
}
