import { balanceSheet } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../../ui/can";

export const dynamic = "force-dynamic";

export default async function BalanceSheetPage({ searchParams }: { searchParams: Promise<{ on?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const on = sp.on || new Date().toISOString().slice(0, 10);
  const bs = await orNotFound(balanceSheet(s, on));
  const Section = ({ title, rows }: { title: string; rows: { code: string; name: string; amount: string }[] }) => (
    <>
      <h2>{title}</h2>
      <div className="scroll"><table className="data"><tbody>{rows.map((r) => <tr key={r.code}><td><span className="mono">{r.code}</span> {r.name}</td><td className="num" style={{ textAlign: "right" }}>{r.amount}</td></tr>)}{rows.length === 0 && <tr><td className="muted">Nothing</td><td /></tr>}</tbody></table></div>
    </>
  );
  return (
    <main>
      <h1>Balance sheet</h1>
      <form className="toolbar" action="/accounting/reports/balance-sheet">
        <label>As of <input type="date" name="on" defaultValue={on} /></label>
        <button className="btn ghost" type="submit">Show</button>
      </form>
      <Section title="Assets" rows={bs.assets} />
      <p><strong>Total assets: {bs.total_assets}</strong></p>
      <Section title="Liabilities" rows={bs.liabilities} />
      <Section title="Equity" rows={bs.equity} />
      <p className="muted">Current earnings (profit not yet moved to equity): {bs.current_earnings}</p>
      <p><strong>Total liabilities and equity: {bs.total_liabilities_and_equity}</strong></p>
    </main>
  );
}
