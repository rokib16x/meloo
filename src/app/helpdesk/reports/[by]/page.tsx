import Link from "next/link";
import { notFound } from "next/navigation";
import { ticketReport, type TicketReportBy } from "@modules/helpdesk/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";

export const dynamic = "force-dynamic";
const BY = ["team", "stage", "assignee", "channel", "priority"];
const PERIODS = [30, 90, 365, 0];

/** Helpdesk Reporting: tickets with response and resolution times and promises kept, grouped by team, stage, agent, channel or priority. */
export default async function HelpdeskReport({ params, searchParams }: { params: Promise<{ by: string }>; searchParams: Promise<{ days?: string }> }) {
  const { by } = await params;
  if (!BY.includes(by)) notFound();
  const sp = await searchParams;
  const days = PERIODS.includes(Number(sp.days)) ? Number(sp.days) : 0;
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(ticketReport(s, { by: by as TicketReportBy, days: days || undefined }));
  const names: Record<string, string> = { team: t("Team"), stage: t("Stage"), assignee: t("Agent"), channel: t("Channel"), priority: t("Priority") };
  const period = (d: number) => (d === 30 ? t("Last 30 days") : d === 90 ? t("Last 90 days") : d === 365 ? t("Last 12 months") : t("All time"));
  const PRIORITY = [t("Low"), t("Medium"), t("High"), t("Urgent")];
  const show = (k: string) => (by === "priority" ? PRIORITY[Number(k)] ?? k : k === "-" ? t("Not set") : k);
  const num = { textAlign: "right" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Helpdesk"), href: "/helpdesk" }, { label: `${t("Tickets analysis")}: ${names[by]}` }]}>
        <p className="toolbar">{PERIODS.map((d) => <Link key={d} href={`/helpdesk/reports/${by}${d ? `?days=${d}` : ""}`} className={`chip${days === d ? " on" : ""}`}>{period(d)}</Link>)}</p>
      </ControlPanel>
      <div className="scroll"><table className="data">
        <thead><tr><th>{names[by]}</th><th className="num" style={num}>{t("Tickets")}</th><th className="num" style={num}>{t("Open")}</th><th className="num" style={num}>{t("Closed")}</th><th className="num" style={num}>{t("Average first answer (hours)")}</th><th className="num" style={num}>{t("Average resolution (hours)")}</th><th className="num" style={num}>{t("Promises kept")}</th><th className="num" style={num}>{t("Promises missed")}</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}><td>{show(r.label)}</td><td className="num" style={num}>{r.tickets}</td><td className="num" style={num}>{r.open}</td><td className="num" style={num}>{r.closed}</td><td className="num" style={num}>{r.avg_first_response_hours ?? "—"}</td><td className="num" style={num}>{r.avg_resolution_hours ?? "—"}</td><td className="num" style={num}>{r.on_time}</td><td className="num" style={num}><b className={r.late ? "bad" : ""}>{r.late}</b></td></tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={8} className="muted">{t("Nothing matches.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
