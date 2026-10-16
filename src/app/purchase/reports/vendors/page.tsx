import Link from "next/link";
import { vendorPerformance } from "@modules/purchase_stock/performance";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";

export const dynamic = "force-dynamic";
const PERIODS = [30, 90, 365, 0];

/** Purchase Reporting: which suppliers deliver when they say they will, and how much of what was ordered arrives. */
export default async function VendorPerformancePage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const sp = await searchParams;
  const days = PERIODS.includes(Number(sp.days)) ? Number(sp.days) : 0;
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(vendorPerformance(s, { days: days || undefined }));
  const label = (d: number) => (d === 30 ? t("Last 30 days") : d === 90 ? t("Last 90 days") : d === 365 ? t("Last 12 months") : t("All time"));
  const num = { textAlign: "right" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Purchase orders"), href: "/purchase" }, { label: t("Supplier performance") }]}>
        <p className="toolbar">{PERIODS.map((d) => <Link key={d} href={`/purchase/reports/vendors${d ? `?days=${d}` : ""}`} className={`chip${days === d ? " on" : ""}`}>{label(d)}</Link>)}</p>
      </ControlPanel>
      <p className="muted">{t("An order is on time when its first goods receipt was done on or before the expected date. Orders without an expected date count only for the quantity.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Supplier")}</th><th className="num" style={num}>{t("Orders received")}</th><th className="num" style={num}>{t("With a promised date")}</th><th className="num" style={num}>{t("On time")}</th><th className="num" style={num}>{t("On time %")}</th><th className="num" style={num}>{t("Average days late")}</th><th className="num" style={num}>{t("Quantity received %")}</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.supplier_id}><td>{r.supplier_name}</td><td className="num" style={num}>{r.received_orders}</td><td className="num" style={num}>{r.promised}</td><td className="num" style={num}>{r.on_time}</td>
              <td className="num" style={num}>{r.on_time_pct === null ? "—" : <span className={`badge ${Number(r.on_time_pct) >= 90 ? "ok" : Number(r.on_time_pct) >= 70 ? "warn" : "bad"}`}>{r.on_time_pct}%</span>}</td>
              <td className="num" style={num}>{r.avg_days_late ?? "—"}</td><td className="num" style={num}>{r.fill_pct === null ? "—" : `${r.fill_pct}%`}</td></tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={7} className="muted">{t("Nothing received yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
