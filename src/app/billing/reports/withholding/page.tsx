import { withholdingReport } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function WithholdingPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const now = new Date();
  const from = sp.from || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  const to = sp.to || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  const r = await orNotFound(withholdingReport(s, { from, to }));
  const right = { textAlign: "right" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Withholding tax") }]} />
      <form className="toolbar" action="/billing/reports/withholding">
        <label>{t("From")} <input type="date" name="from" defaultValue={from} /></label>
        <label>{t("To")} <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn ghost" type="submit">{t("Show")}</button>
      </form>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Date")}</th><th>{t("Payment")}</th><th>{t("Contact")}</th><th>{t("Withholding tax")}</th><th>{t("Direction")}</th><th style={right}>{t("Held back")}</th></tr></thead>
        <tbody>
          {r.rows.map((x) => <tr key={x.payment_id}><td>{x.payment_date}</td><td>{x.number}</td><td>{x.party_name}</td><td>{x.category}</td><td>{x.kind === "out" ? t("Held from supplier") : t("Held by customer")}</td><td className="num" style={right}>{x.withheld_base}</td></tr>)}
          {r.rows.length === 0 && <tr><td colSpan={6} className="muted">{t("Nothing was held back in this period.")}</td></tr>}
        </tbody>
      </table></div>
      <p><strong>{t("We owe the tax authority {owed}. Customers paid {claimable} on our behalf.", { owed: r.owed, claimable: r.claimable })}</strong></p>
    </main>
  );
}
