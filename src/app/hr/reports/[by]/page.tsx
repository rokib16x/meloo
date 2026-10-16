import Link from "next/link";
import { notFound } from "next/navigation";
import { attendanceReport, headcountReport, leaveReport, type HeadcountBy, type LeaveReportBy } from "@modules/hr/reports";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";

export const dynamic = "force-dynamic";
const HEAD = ["department", "job", "manager", "year"];
const LEAVE = ["employee", "type", "month"];
const PERIODS = [7, 30, 90];

/** People reports: `headcount-<dimension>`, `leave-<dimension>` (this year) and `attendance` (hours worked, with overtime). */
export default async function HrReport({ params, searchParams }: { params: Promise<{ by: string }>; searchParams: Promise<{ days?: string }> }) {
  const { by } = await params;
  const [kind, dim = ""] = by.split("-");
  const ok = (kind === "headcount" && HEAD.includes(dim)) || (kind === "leave" && LEAVE.includes(dim)) || by === "attendance";
  if (!ok) notFound();
  const s = await requireSession();
  const t = await getT();
  const num = { textAlign: "right" } as const;
  const names: Record<string, string> = { department: t("Department"), job: t("Job position"), manager: t("Manager"), year: t("Hiring year"), employee: t("Employee"), type: t("Time off type"), month: t("Month") };
  const show = (k: string) => (k === "-" ? t("Not set") : k);

  if (kind === "headcount") {
    const rows = await orNotFound(headcountReport(s, dim as HeadcountBy));
    return (
      <main>
        <ControlPanel crumbs={[{ label: t("People"), href: "/hr" }, { label: `${t("Headcount")}: ${names[dim]}` }]} />
        <div className="scroll"><table className="data">
          <thead><tr><th>{names[dim]}</th><th className="num" style={num}>{t("Active")}</th><th className="num" style={num}>{t("Left")}</th></tr></thead>
          <tbody>
            {rows.map((r) => <tr key={r.key}><td>{show(r.label)}</td><td className="num" style={num}>{r.active}</td><td className="num" style={num}>{r.left}</td></tr>)}
            {rows.length === 0 && <tr><td colSpan={3} className="muted">{t("Nothing matches.")}</td></tr>}
          </tbody>
          {rows.length > 0 && <tfoot><tr><th>{t("Total")}</th><th className="num" style={num}>{rows.reduce((n, r) => n + r.active, 0)}</th><th className="num" style={num}>{rows.reduce((n, r) => n + r.left, 0)}</th></tr></tfoot>}
        </table></div>
      </main>
    );
  }
  if (kind === "leave") {
    const rows = await orNotFound(leaveReport(s, { by: dim as LeaveReportBy }));
    return (
      <main>
        <ControlPanel crumbs={[{ label: t("People"), href: "/hr" }, { label: `${t("Time off")}: ${names[dim]}` }]} />
        <div className="scroll"><table className="data">
          <thead><tr><th>{names[dim]}</th><th className="num" style={num}>{t("Approved days")}</th><th className="num" style={num}>{t("Waiting days")}</th><th className="num" style={num}>{t("Refused days")}</th></tr></thead>
          <tbody>
            {rows.map((r) => <tr key={r.key}><td>{show(r.label)}</td><td className="num" style={num}>{r.approved}</td><td className="num" style={num}>{r.requested}</td><td className="num" style={num}>{r.refused}</td></tr>)}
            {rows.length === 0 && <tr><td colSpan={4} className="muted">{t("Nothing matches.")}</td></tr>}
          </tbody>
        </table></div>
      </main>
    );
  }
  const sp = await searchParams;
  const days = PERIODS.includes(Number(sp.days)) ? Number(sp.days) : 30;
  const rows = await orNotFound(attendanceReport(s, { days }));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("People"), href: "/hr" }, { label: t("Hours worked") }]}>
        <p className="toolbar">{PERIODS.map((d) => <Link key={d} href={`/hr/reports/attendance?days=${d}`} className={`chip${days === d ? " on" : ""}`}>{t("Last {n} days", { n: d })}</Link>)}</p>
      </ControlPanel>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Employee")}</th><th className="num" style={num}>{t("Days worked")}</th><th className="num" style={num}>{t("Hours")}</th><th className="num" style={num}>{t("Overtime hours")}</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.key}><td>{r.label}</td><td className="num" style={num}>{r.days}</td><td className="num" style={num}>{r.hours}</td><td className="num" style={num}>{r.overtime}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={4} className="muted">{t("Nothing matches.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
