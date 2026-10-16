import Link from "next/link";
import { notFound } from "next/navigation";
import { productionReport, workCenterReport, type ProductionBy } from "@modules/manufacturing/routing";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";

export const dynamic = "force-dynamic";
const PERIODS = [30, 90, 365, 0];

/** Manufacturing Reporting: `work-centers` (planned against actual time, efficiency, cost) and `production-product` / `production-month`. */
export default async function MfgReport({ params, searchParams }: { params: Promise<{ by: string }>; searchParams: Promise<{ days?: string }> }) {
  const { by } = await params;
  if (!["work-centers", "production-product", "production-month"].includes(by)) notFound();
  const sp = await searchParams;
  const days = PERIODS.includes(Number(sp.days)) ? Number(sp.days) : 0;
  const s = await requireSession();
  const t = await getT();
  const right = { textAlign: "right" } as const;
  const period = (d: number) => (d === 30 ? t("Last 30 days") : d === 90 ? t("Last 90 days") : d === 365 ? t("Last 12 months") : t("All time"));
  const bar = <p className="toolbar">{PERIODS.map((d) => <Link key={d} href={`/manufacturing/reports/${by}${d ? `?days=${d}` : ""}`} className={`chip${days === d ? " on" : ""}`}>{period(d)}</Link>)}</p>;

  if (by === "work-centers") {
    const rows = await orNotFound(workCenterReport(s, { days: days || undefined }));
    const showCost = rows.some((r) => r.cost !== null);
    return (
      <main>
        <ControlPanel crumbs={[{ label: t("Manufacturing orders"), href: "/manufacturing" }, { label: t("Work centers") }]}>{bar}</ControlPanel>
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Work center")}</th><th style={right}>{t("Steps")}</th><th style={right}>{t("Finished")}</th><th style={right}>{t("Planned minutes")}</th><th style={right}>{t("Minutes worked")}</th><th style={right}>{t("Efficiency %")}</th>{showCost && <th style={right}>{t("Cost of operations")}</th>}</tr></thead>
          <tbody>
            {rows.map((r) => <tr key={r.key}><td>{r.label}</td><td className="num" style={right}>{r.steps}</td><td className="num" style={right}>{r.done}</td><td className="num" style={right}>{r.planned_minutes}</td><td className="num" style={right}>{r.actual_minutes}</td><td className="num" style={right}>{r.efficiency ?? "—"}</td>{showCost && <td className="num" style={right}>{r.cost}</td>}</tr>)}
            {rows.length === 0 && <tr><td colSpan={7} className="muted">{t("Nothing matches.")}</td></tr>}
          </tbody>
        </table></div>
      </main>
    );
  }
  const dim = by === "production-month" ? "month" : "product";
  const rows = await orNotFound(productionReport(s, { by: dim as ProductionBy, days: days || undefined }));
  const showCost = rows.some((r) => r.parts_cost !== null);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Manufacturing orders"), href: "/manufacturing" }, { label: dim === "month" ? t("Production by month") : t("Production by product") }]}>{bar}</ControlPanel>
      <div className="scroll"><table className="data">
        <thead><tr><th>{dim === "month" ? t("Month") : t("Product")}</th><th style={right}>{t("Orders")}</th><th style={right}>{t("Quantity made")}</th>{showCost && <th style={right}>{t("Cost of the parts")}</th>}</tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.key}><td>{r.label}</td><td className="num" style={right}>{r.orders}</td><td className="num" style={right}>{Number(r.qty)}</td>{showCost && <td className="num" style={right}>{r.parts_cost}</td>}</tr>)}
          {rows.length === 0 && <tr><td colSpan={4} className="muted">{t("Nothing matches.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
