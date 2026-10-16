import Link from "next/link";
import { notFound } from "next/navigation";
import { applicationReport, type ApplicationBy } from "@modules/recruitment/reports";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";

export const dynamic = "force-dynamic";
const BY = ["opening", "stage", "month", "source", "refusal"];
const PERIODS = [30, 90, 365, 0];

/** Recruitment Reporting: applicants by job opening, stage, month, source and refusal reason, with hire rate and days to hire. */
export default async function RecruitmentReport({ params, searchParams }: { params: Promise<{ by: string }>; searchParams: Promise<{ days?: string }> }) {
  const { by } = await params;
  if (!BY.includes(by)) notFound();
  const sp = await searchParams;
  const days = PERIODS.includes(Number(sp.days)) ? Number(sp.days) : 0;
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(applicationReport(s, { by: by as ApplicationBy, days: days || undefined }));
  const names: Record<string, string> = { opening: t("Opening"), stage: t("Stage"), month: t("Month"), source: t("Source"), refusal: t("Reason for refusing") };
  const period = (d: number) => (d === 30 ? t("Last 30 days") : d === 90 ? t("Last 90 days") : d === 365 ? t("Last 12 months") : t("All time"));
  const right = { textAlign: "right" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Applicants"), href: "/recruitment" }, { label: `${t("Applicant analysis")}: ${names[by]}` }]}>
        <p className="toolbar">{PERIODS.map((d) => <Link key={d} href={`/recruitment/reports/${by}${d ? `?days=${d}` : ""}`} className={`chip${days === d ? " on" : ""}`}>{period(d)}</Link>)}</p>
      </ControlPanel>
      <div className="scroll"><table className="data">
        <thead><tr><th>{names[by]}</th><th style={right}>{t("Applicants")}</th><th style={right}>{t("Active")}</th><th style={right}>{t("Hired")}</th><th style={right}>{t("Refused")}</th><th style={right}>{t("Hire rate %")}</th><th style={right}>{t("Days to hire")}</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.key}><td>{r.label === "-" ? t("Not set") : r.label}</td><td className="num" style={right}>{r.applicants}</td><td className="num" style={right}>{r.active}</td><td className="num" style={right}>{r.hired}</td><td className="num" style={right}>{r.refused}</td><td className="num" style={right}>{r.hire_rate ?? "—"}</td><td className="num" style={right}>{r.avg_days_to_hire ?? "—"}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={7} className="muted">{t("Nothing matches.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
