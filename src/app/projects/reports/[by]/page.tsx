import Link from "next/link";
import { notFound } from "next/navigation";
import { taskReport, timeReport, type TaskReportBy, type TimeReportBy } from "@modules/projects/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";

export const dynamic = "force-dynamic";
const TASK_BY = ["project", "stage", "assignee", "state"];
const TIME_BY = ["employee", "project", "task", "billing"];
const PERIODS = [30, 90, 365, 0];

/** Reporting menu of Projects: `tasks-<dimension>` is the Tasks Analysis, `time-<dimension>` the Timesheets reports. */
export default async function ProjectReport({ params, searchParams }: { params: Promise<{ by: string }>; searchParams: Promise<{ days?: string }> }) {
  const { by } = await params;
  const [kind, dim = ""] = by.split("-");
  if (!((kind === "tasks" && TASK_BY.includes(dim)) || (kind === "time" && TIME_BY.includes(dim)))) notFound();
  const s = await requireSession();
  const t = await getT();
  const days = PERIODS.includes(Number((await searchParams).days)) ? Number((await searchParams).days) : 0;
  const names: Record<string, string> = { project: t("Project"), stage: t("Stage"), assignee: t("Assignee"), state: t("Status"), employee: t("Employee"), task: t("Task"), billing: t("Billing type") };
  const period = (d: number) => (d === 30 ? t("Last 30 days") : d === 90 ? t("Last 90 days") : d === 365 ? t("Last 12 months") : t("All time"));
  const crumb = kind === "tasks" ? t("Tasks analysis") : t("Timesheets");
  const title = `${crumb}: ${names[dim]}`;

  if (kind === "tasks") {
    const rows = await orNotFound(taskReport(s, dim as TaskReportBy));
    return (
      <main>
        <ControlPanel crumbs={[{ label: t("Projects"), href: "/projects" }, { label: title }]} />
        <div className="scroll"><table className="data">
          <thead><tr><th>{names[dim]}</th><th className="num" style={{ textAlign: "right" }}>{t("Tasks")}</th><th className="num" style={{ textAlign: "right" }}>{t("Open")}</th><th className="num" style={{ textAlign: "right" }}>{t("Overdue")}</th><th className="num" style={{ textAlign: "right" }}>{t("Planned hours")}</th><th className="num" style={{ textAlign: "right" }}>{t("Hours logged")}</th></tr></thead>
          <tbody>
            {rows.map((r) => <tr key={r.key}><td>{dim === "state" ? ({ open: t("Open"), done: t("Done"), cancelled: t("Cancelled") } as Record<string, string>)[r.label] ?? r.label : r.label === "-" ? t("Not set") : r.label}</td><td className="num" style={{ textAlign: "right" }}>{r.tasks}</td><td className="num" style={{ textAlign: "right" }}>{r.open}</td><td className="num" style={{ textAlign: "right" }}>{r.overdue}</td><td className="num" style={{ textAlign: "right" }}>{r.planned}</td><td className="num" style={{ textAlign: "right" }}>{r.logged}</td></tr>)}
            {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("Nothing matches.")}</td></tr>}
          </tbody>
        </table></div>
      </main>
    );
  }
  const rows = await orNotFound(timeReport(s, { by: dim as TimeReportBy, days: days || undefined }));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Projects"), href: "/projects" }, { label: title }]}>
        <p className="toolbar">{PERIODS.map((d) => <Link key={d} href={`/projects/reports/${by}${d ? `?days=${d}` : ""}`} className={`chip${days === d ? " on" : ""}`}>{period(d)}</Link>)}</p>
      </ControlPanel>
      <div className="scroll"><table className="data">
        <thead><tr><th>{names[dim]}</th><th className="num" style={{ textAlign: "right" }}>{t("Hours")}</th><th className="num" style={{ textAlign: "right" }}>{t("Billable hours")}</th><th className="num" style={{ textAlign: "right" }}>{t("Not yet billed")}</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.key}><td>{dim === "billing" ? (r.label === "billable" ? t("Billable") : t("Not billable")) : r.label === "-" ? t("Not set") : r.label}</td><td className="num" style={{ textAlign: "right" }}>{r.hours}</td><td className="num" style={{ textAlign: "right" }}>{r.billable}</td><td className="num" style={{ textAlign: "right" }}>{r.unbilled}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={4} className="muted">{t("Nothing matches.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
