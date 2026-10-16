import { notFound } from "next/navigation";
import { leadSummary, type LeadFilter, type LeadGroup } from "@modules/crm/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";

export const dynamic = "force-dynamic";

/** The CRM reports of the ERP's Reporting menu, each one a grouping of the same leads: Forecast (open deals by expected close month), Pipeline (by stage), Leads (by source), Salespersons, Won and lost. */
export default async function CrmReport({ params }: { params: Promise<{ by: string }> }) {
  const { by } = await params;
  const s = await requireSession();
  const t = await getT();
  const REPORTS: Record<string, { title: string; first: string; group: LeadGroup; filter: LeadFilter }> = {
    forecast: { title: t("Forecast"), first: t("Expected close"), group: "month", filter: { kind: "opportunity", states: ["open"] } },
    pipeline: { title: t("Pipeline"), first: t("Stage"), group: "stage", filter: { kind: "opportunity", states: ["open"] } },
    leads: { title: t("Leads"), first: t("Source"), group: "source", filter: { kind: "lead", states: ["open"] } },
    salespersons: { title: t("Salespersons"), first: t("Salesperson"), group: "owner", filter: { states: ["open", "won"] } },
    outcome: { title: t("Won and lost"), first: t("Result"), group: "state", filter: { states: ["won", "lost"] } },
  };
  const r = REPORTS[by];
  if (!r) notFound();
  const rows = await orNotFound(leadSummary(s, r.group, r.filter));
  const max = Math.max(...rows.map((x) => Number(x.revenue)), 0) || 1;
  const label = (k: string) => (r.group === "state" ? (k === "won" ? t("Won") : k === "lost" ? t("Lost") : k) : k === "-" ? t("Not set") : k);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Pipeline"), href: "/crm" }, { label: r.title }]} />
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{r.first}</th><th style={{ textAlign: "right" }}>{t("Deals")}</th><th style={{ textAlign: "right" }}>{t("Expected revenue")}</th><th style={{ textAlign: "right" }}>{t("Weighted")}</th><th /></tr></thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.key}>
                <td>{label(x.label)}</td>
                <td className="num" style={{ textAlign: "right" }}>{x.count}</td>
                <td className="num" style={{ textAlign: "right" }}>{x.revenue}</td>
                <td className="num" style={{ textAlign: "right" }}>{x.weighted}</td>
                <td style={{ width: "25%" }}><div style={{ height: 8, borderRadius: 4, background: "var(--primary)", width: `${Math.max((Number(x.revenue) / max) * 100, 1)}%` }} /></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="muted">{t("Nothing matches.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
