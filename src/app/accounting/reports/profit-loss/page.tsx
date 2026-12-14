import { currentFiscalYear } from "@modules/accounting/setup";
import { listDimensions, profitAndLoss, profitByTag } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function ProfitLossPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; by?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  // This fiscal year by default (it may run July to June).
  const fy = await currentFiscalYear(s).catch(() => ({ from: `${new Date().getUTCFullYear()}-01-01`, to: `${new Date().getUTCFullYear()}-12-31` }));
  const from = sp.from || fy.from;
  const to = sp.to || fy.to;
  const dims = await orNotFound(listDimensions(s));
  const by = dims.find((d) => d.key === sp.by)?.key;
  const pl = await profitAndLoss(s, { from, to });
  const split = by ? await profitByTag(s, { dimensionKey: by, from, to }) : [];
  const dimName = dims.find((d) => d.key === by)?.name;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Profit and loss") }]} />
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
