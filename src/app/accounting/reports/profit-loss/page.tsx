import { listDimensions, profitAndLoss, profitByTag } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";

export const dynamic = "force-dynamic";

export default async function ProfitLossPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; by?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const year = new Date().getFullYear();
  const from = sp.from || `${year}-01-01`;
  const to = sp.to || `${year}-12-31`;
  const dims = await orNotFound(listDimensions(s));
  const by = dims.find((d) => d.key === sp.by)?.key;
  const pl = await profitAndLoss(s, { from, to });
  const split = by ? await profitByTag(s, { dimensionKey: by, from, to }) : [];
  const dimName = dims.find((d) => d.key === by)?.name;
  return (
    <main>
      <h1>{t("Profit and loss")}</h1>
      <form className="toolbar" action="/accounting/reports/profit-loss">
        <label>{t("From")} <input type="date" name="from" defaultValue={from} /></label>
        <label>{t("To")} <input type="date" name="to" defaultValue={to} /></label>
        <label>{t("Split by")} <select name="by" defaultValue={by ?? ""}><option value="">{t("Nothing")}</option>{dims.map((d) => <option key={d.id} value={d.key}>{d.name}</option>)}</select></label>
        <button className="btn ghost" type="submit">{t("Show")}</button>
      </form>
      {by && (
        <>
          <h2>{t("Profit by {name}", { name: dimName?.toLowerCase() ?? "" })}</h2>
          <div className="scroll">
            <table className="data">
              <thead><tr><th>{dimName}</th><th style={{ textAlign: "right" }}>{t("Income")}</th><th style={{ textAlign: "right" }}>{t("Expenses")}</th><th style={{ textAlign: "right" }}>{t("Profit")}</th></tr></thead>
              <tbody>{split.map((r) => <tr key={r.value}><td>{r.value}</td><td className="num" style={{ textAlign: "right" }}>{r.income}</td><td className="num" style={{ textAlign: "right" }}>{r.expense}</td><td className="num" style={{ textAlign: "right" }}>{r.profit}</td></tr>)}</tbody>
            </table>
          </div>
        </>
      )}
      <h2>{t("Income")}</h2>
      <div className="scroll"><table className="data"><tbody>{pl.income.map((r) => <tr key={r.account_id}><td><span className="mono">{r.code}</span> {r.name}</td><td className="num" style={{ textAlign: "right" }}>{r.amount}</td></tr>)}<tr><td><strong>{t("Total income")}</strong></td><td className="num" style={{ textAlign: "right" }}><strong>{pl.total_income}</strong></td></tr></tbody></table></div>
      <h2>{t("Expenses")}</h2>
      <div className="scroll"><table className="data"><tbody>{pl.expense.map((r) => <tr key={r.account_id}><td><span className="mono">{r.code}</span> {r.name}</td><td className="num" style={{ textAlign: "right" }}>{r.amount}</td></tr>)}<tr><td><strong>{t("Total expenses")}</strong></td><td className="num" style={{ textAlign: "right" }}><strong>{pl.total_expense}</strong></td></tr></tbody></table></div>
      <h2>{t("Profit: {amount}", { amount: pl.profit })}</h2>
    </main>
  );
}
