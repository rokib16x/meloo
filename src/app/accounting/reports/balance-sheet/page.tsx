import { balanceSheet } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function BalanceSheetPage({ searchParams }: { searchParams: Promise<{ on?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const on = sp.on || new Date().toISOString().slice(0, 10);
  const bs = await orNotFound(balanceSheet(s, on));
  const Section = ({ title, rows }: { title: string; rows: { code: string; name: string; amount: string }[] }) => (
    <>
      <h2>{title}</h2>
      <div className="scroll"><table className="data"><tbody>{rows.map((r) => <tr key={r.code}><td><span className="mono">{r.code}</span> {r.name}</td><td className="num" style={{ textAlign: "right" }}>{r.amount}</td></tr>)}{rows.length === 0 && <tr><td className="muted">{t("Nothing")}</td><td /></tr>}</tbody></table></div>
    </>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Balance sheet") }]} />
      <form className="toolbar" action="/accounting/reports/balance-sheet">
        <label>{t("As of")} <input type="date" name="on" defaultValue={on} /></label>
        <button className="btn ghost" type="submit">{t("Show")}</button>
      </form>
      <Section title={t("Assets")} rows={bs.assets} />
      <p><strong>{t("Total assets: {amount}", { amount: bs.total_assets })}</strong></p>
      <Section title={t("Liabilities")} rows={bs.liabilities} />
      <Section title={t("Equity")} rows={bs.equity} />
      <p className="muted">{t("Current earnings (profit not yet moved to equity): {amount}", { amount: bs.current_earnings })}</p>
      <p><strong>{t("Total liabilities and equity: {amount}", { amount: bs.total_liabilities_and_equity })}</strong></p>
    </main>
  );
}
