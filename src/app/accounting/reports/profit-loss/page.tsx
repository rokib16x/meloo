import { listDimensions, profitAndLoss, profitByTag } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../../ui/can";

export const dynamic = "force-dynamic";

export default async function ProfitLossPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; by?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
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
      <h1>Profit and loss</h1>
      <form className="toolbar" action="/accounting/reports/profit-loss">
        <label>From <input type="date" name="from" defaultValue={from} /></label>
        <label>To <input type="date" name="to" defaultValue={to} /></label>
        <label>Split by <select name="by" defaultValue={by ?? ""}><option value="">Nothing</option>{dims.map((d) => <option key={d.id} value={d.key}>{d.name}</option>)}</select></label>
        <button className="btn ghost" type="submit">Show</button>
      </form>
      {by && (
        <>
          <h2>Profit by {dimName?.toLowerCase()}</h2>
          <div className="scroll">
            <table className="data">
              <thead><tr><th>{dimName}</th><th style={{ textAlign: "right" }}>Income</th><th style={{ textAlign: "right" }}>Expenses</th><th style={{ textAlign: "right" }}>Profit</th></tr></thead>
              <tbody>{split.map((r) => <tr key={r.value}><td>{r.value}</td><td className="num" style={{ textAlign: "right" }}>{r.income}</td><td className="num" style={{ textAlign: "right" }}>{r.expense}</td><td className="num" style={{ textAlign: "right" }}>{r.profit}</td></tr>)}</tbody>
            </table>
          </div>
        </>
      )}
      <h2>Income</h2>
      <div className="scroll"><table className="data"><tbody>{pl.income.map((r) => <tr key={r.account_id}><td><span className="mono">{r.code}</span> {r.name}</td><td className="num" style={{ textAlign: "right" }}>{r.amount}</td></tr>)}<tr><td><strong>Total income</strong></td><td className="num" style={{ textAlign: "right" }}><strong>{pl.total_income}</strong></td></tr></tbody></table></div>
      <h2>Expenses</h2>
      <div className="scroll"><table className="data"><tbody>{pl.expense.map((r) => <tr key={r.account_id}><td><span className="mono">{r.code}</span> {r.name}</td><td className="num" style={{ textAlign: "right" }}>{r.amount}</td></tr>)}<tr><td><strong>Total expenses</strong></td><td className="num" style={{ textAlign: "right" }}><strong>{pl.total_expense}</strong></td></tr></tbody></table></div>
      <h2>Profit: {pl.profit}</h2>
    </main>
  );
}
