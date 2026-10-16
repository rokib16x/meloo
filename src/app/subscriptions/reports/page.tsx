import Link from "next/link";
import { churnByMonth, churnByReason } from "@modules/subscriptions/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";

export const dynamic = "force-dynamic";
const PERIODS = [30, 90, 365, 0];

/** Subscriptions Reporting: recurring revenue won and lost each month, and why customers leave. */
export default async function ChurnPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const sp = await searchParams;
  const days = PERIODS.includes(Number(sp.days)) ? Number(sp.days) : 0;
  const s = await requireSession();
  const t = await getT();
  const [reasons, months] = await orNotFound(Promise.all([churnByReason(s, { days: days || undefined }), churnByMonth(s, { months: 12 })]));
  const period = (d: number) => (d === 30 ? t("Last 30 days") : d === 90 ? t("Last 90 days") : d === 365 ? t("Last 12 months") : t("All time"));
  const num = { textAlign: "right" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Subscriptions"), href: "/subscriptions" }, { label: t("Churn") }]} />
      <h2>{t("Recurring revenue by month")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Month")}</th><th className="num" style={num}>{t("Started")}</th><th className="num" style={num}>{t("New monthly revenue")}</th><th className="num" style={num}>{t("Closed")}</th><th className="num" style={num}>{t("Monthly revenue lost")}</th><th className="num" style={num}>{t("Net")}</th></tr></thead>
        <tbody>{months.map((m) => (
          <tr key={m.month}><td>{m.month}</td><td className="num" style={num}>{m.new_subscriptions}</td><td className="num" style={num}>{m.new_mrr}</td><td className="num" style={num}>{m.closed_subscriptions}</td><td className="num" style={num}>{m.closed_mrr}</td><td className="num" style={num}><b className={Number(m.net_mrr) < 0 ? "bad" : ""}>{m.net_mrr}</b></td></tr>
        ))}</tbody>
      </table></div>
      <h2>{t("Why customers leave")}</h2>
      <p className="toolbar">{PERIODS.map((d) => <Link key={d} href={`/subscriptions/reports${d ? `?days=${d}` : ""}`} className={`chip${days === d ? " on" : ""}`}>{period(d)}</Link>)}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Reason")}</th><th className="num" style={num}>{t("Closed")}</th><th className="num" style={num}>{t("Monthly revenue lost")}</th><th className="num" style={num}>{t("Share")}</th></tr></thead>
        <tbody>
          {reasons.map((r) => <tr key={r.key}><td>{r.label === "-" ? t("No reason given") : r.label}</td><td className="num" style={num}>{r.closed}</td><td className="num" style={num}>{r.mrr_lost}</td><td className="num" style={num}>{r.share_pct ?? "0"}%</td></tr>)}
          {reasons.length === 0 && <tr><td colSpan={4} className="muted">{t("Nothing closed in this period.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
