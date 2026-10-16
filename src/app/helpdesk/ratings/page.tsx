import Link from "next/link";
import { ratingSummary, type RatingBy } from "@modules/helpdesk/ratings";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";

export const dynamic = "force-dynamic";
const PERIODS = [30, 90, 365, 0];

/** Helpdesk Reporting: what customers said after tickets were closed, per agent or per team. */
export default async function RatingsPage({ searchParams }: { searchParams: Promise<{ by?: string; days?: string }> }) {
  const sp = await searchParams;
  const by: RatingBy = sp.by === "team" ? "team" : "agent";
  const days = PERIODS.includes(Number(sp.days)) ? Number(sp.days) : 0;
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(ratingSummary(s, { by, days: days || undefined }));
  const period = (d: number) => (d === 30 ? t("Last 30 days") : d === 90 ? t("Last 90 days") : d === 365 ? t("Last 12 months") : t("All time"));
  const q = (b: string, d: number) => `/helpdesk/ratings?by=${b}${d ? `&days=${d}` : ""}`;
  const num = { textAlign: "right" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Helpdesk"), href: "/helpdesk" }, { label: t("Customer ratings") }]}>
        <p className="toolbar">
          <Link href={q("agent", days)} className={`chip${by === "agent" ? " on" : ""}`}>{t("By agent")}</Link>
          <Link href={q("team", days)} className={`chip${by === "team" ? " on" : ""}`}>{t("By team")}</Link>
          {PERIODS.map((d) => <Link key={d} href={q(by, d)} className={`chip${days === d ? " on" : ""}`}>{period(d)}</Link>)}
        </p>
      </ControlPanel>
      <div className="scroll"><table className="data">
        <thead><tr><th>{by === "agent" ? t("Agent") : t("Team")}</th><th className="num" style={num}>{t("Ratings")}</th><th className="num" style={num}>{t("Average (out of 5)")}</th><th className="num" style={num}>{t("Happy (4 or 5 stars)")}</th><th className="num" style={num}>{t("Unhappy (1 or 2 stars)")}</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}><td>{r.label === "-" ? t("Not set") : r.label}</td><td className="num" style={num}>{r.ratings}</td><td className="num" style={num}>{r.average}</td><td className="num" style={num}>{r.good_pct}%</td><td className="num" style={num}><b className={r.bad ? "bad" : ""}>{r.bad}</b></td></tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={5} className="muted">{t("No ratings yet. Customers are asked when a ticket is closed.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
