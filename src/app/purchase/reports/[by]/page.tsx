import Link from "next/link";
import { notFound } from "next/navigation";
import { purchaseReport, type PurchaseReportBy } from "@modules/purchase/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";

export const dynamic = "force-dynamic";
const BY: PurchaseReportBy[] = ["month", "buyer", "product", "supplier"];
const PERIODS = [30, 90, 365, 0];

export default async function PurchaseReportPage({ params, searchParams }: { params: Promise<{ by: string }>; searchParams: Promise<{ days?: string }> }) {
  const { by } = await params;
  if (!(BY as string[]).includes(by)) notFound();
  const { days } = await searchParams;
  const period = PERIODS.includes(Number(days)) ? Number(days) : 0;
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(purchaseReport(s, { by: by as PurchaseReportBy, days: period || undefined }));
  const title = { month: t("Purchases by month"), buyer: t("Purchases by buyer"), product: t("Purchases by product"), supplier: t("Purchases by supplier") }[by as PurchaseReportBy];
  const first = { month: t("Month"), buyer: t("Buyer"), product: t("Product"), supplier: t("Supplier") }[by as PurchaseReportBy];
  const label = (d: number) => (d === 30 ? t("Last 30 days") : d === 90 ? t("Last 90 days") : d === 365 ? t("Last 12 months") : t("All time"));
  const max = Math.max(...rows.map((r) => Number(r.net)), 0) || 1;
  const totalNet = rows.reduce((n, r) => n + Number(r.net) * 100, 0) / 100; // display only; the database added each row up
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Purchase orders"), href: "/purchase" }, { label: title }]}>
        <p className="toolbar">
          {PERIODS.map((d) => <Link key={d} href={`/purchase/reports/${by}${d ? `?days=${d}` : ""}`} className={`chip${period === d ? " on" : ""}`}>{label(d)}</Link>)}
        </p>
      </ControlPanel>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{first}</th><th style={{ textAlign: "right" }}>{t("Orders")}</th>{by === "product" && <th style={{ textAlign: "right" }}>{t("Quantity")}</th>}<th style={{ textAlign: "right" }}>{t("Purchases (before tax)")}</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.label}</td>
                <td className="num" style={{ textAlign: "right" }}>{r.orders}</td>
                {by === "product" && <td className="num" style={{ textAlign: "right" }}>{Number(r.qty)}</td>}
                <td className="num" style={{ textAlign: "right" }}>{r.net}</td>
                <td style={{ width: "30%" }}><div style={{ height: 8, borderRadius: 4, background: "var(--primary)", width: `${Math.max((Number(r.net) / max) * 100, 1)}%` }} /></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="muted">{t("Nothing matches.")}</td></tr>}
          </tbody>
          {rows.length > 0 && <tfoot><tr><th>{t("Total")}</th><th className="num" style={{ textAlign: "right" }}>{rows.reduce((n, r) => n + r.orders, 0)}</th>{by === "product" && <th />}<th className="num" style={{ textAlign: "right" }}>{totalNet.toFixed(2)}</th><th /></tr></tfoot>}
        </table>
      </div>
    </main>
  );
}
