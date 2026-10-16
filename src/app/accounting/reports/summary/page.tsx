import { executiveSummary } from "@modules/accounting/review";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { KpiStrip } from "../../../ui/kit/dashboard";

export const dynamic = "force-dynamic";

export default async function SummaryPage() {
  const s = await requireSession();
  const t = await getT();
  const x = await orNotFound(executiveSummary(s));
  const right = { textAlign: "right" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Accounting"), href: "/accounting" }, { label: t("Executive summary") }]} />
      <KpiStrip items={[
        { label: t("Cash and bank"), value: x.cash },
        { label: t("Customers owe us"), value: x.receivable },
        { label: t("We owe suppliers"), value: x.payable, tone: Number(x.payable) > 0 ? "warn" : undefined },
        { label: t("Profit this year"), value: x.year.profit, tone: Number(x.year.profit) < 0 ? "bad" : "ok" },
      ]} />
      <div className="scroll"><table className="data">
        <thead><tr><th /><th style={right}>{t("This month")}</th><th style={right}>{t("This year")}</th></tr></thead>
        <tbody>
          <tr><td>{t("Income")}</td><td className="num" style={right}>{x.month.income}</td><td className="num" style={right}>{x.year.income}</td></tr>
          <tr><td>{t("Expenses")}</td><td className="num" style={right}>{x.month.expense}</td><td className="num" style={right}>{x.year.expense}</td></tr>
        </tbody>
        <tfoot><tr><td><b>{t("Profit")}</b></td><td className="num" style={right}><b>{x.month.profit}</b></td><td className="num" style={right}><b>{x.year.profit}</b></td></tr></tfoot>
      </table></div>
    </main>
  );
}
