import { cashFlow } from "@modules/accounting/extras";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function CashFlowPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const year = new Date().getFullYear();
  const from = sp.from || `${year}-01-01`;
  const to = sp.to || `${year}-12-31`;
  const f = await orNotFound(cashFlow(s, { from, to }));
  return (
    <main>
      <h1>{t("Cash flow")}</h1>
      <p className="lead">{t("Where the money in your bank and cash accounts came from and went to, by the account on the other side of each entry.")}</p>
      <form className="toolbar" action="/accounting/reports/cash-flow">
        <label>{t("From")} <input type="date" name="from" defaultValue={from} /></label>
        <label>{t("To")} <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn ghost" type="submit">{t("Show")}</button>
      </form>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Account")}</th><th style={right}>{t("Money in")}</th><th style={right}>{t("Money out")}</th></tr></thead>
        <tbody>
          <tr><td><strong>{t("Cash at the start")}</strong></td><td /><td className="num" style={right}><strong>{f.opening}</strong></td></tr>
          {f.rows.map((r) => <tr key={r.code}><td><span className="mono">{r.code}</span> {r.name}</td><td className="num" style={right}>{Number(r.inflow) ? r.inflow : ""}</td><td className="num" style={right}>{Number(r.outflow) ? r.outflow : ""}</td></tr>)}
          <tr><td><strong>{t("Total")}</strong></td><td className="num" style={right}><strong>{f.inflow}</strong></td><td className="num" style={right}><strong>{f.outflow}</strong></td></tr>
          <tr><td><strong>{t("Cash at the end")}</strong></td><td /><td className="num" style={right}><strong>{f.closing}</strong></td></tr>
        </tbody>
      </table></div>
    </main>
  );
}
