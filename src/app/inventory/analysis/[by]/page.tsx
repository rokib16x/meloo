import Link from "next/link";
import { notFound } from "next/navigation";
import { moveAnalysis, type MoveAnalysisBy } from "@modules/inventory/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";

export const dynamic = "force-dynamic";
const BY = ["product", "month", "source", "location"];
const PERIODS = [30, 90, 365, 0];

/** Moves Analysis: what came in and went out, by product, month, the other side of the move, or location. */
export default async function AnalysisPage({ params, searchParams }: { params: Promise<{ by: string }>; searchParams: Promise<{ days?: string }> }) {
  const { by } = await params;
  if (!BY.includes(by)) notFound();
  const sp = await searchParams;
  const days = PERIODS.includes(Number(sp.days)) ? Number(sp.days) : 0;
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(moveAnalysis(s, { by: by as MoveAnalysisBy, days: days || undefined }));
  const names: Record<string, string> = { product: t("Product"), month: t("Month"), source: t("Other side"), location: t("Location") };
  const kind: Record<string, string> = { supplier: t("Suppliers"), customer: t("Customers"), adjustment: t("Counts and adjustments"), internal: t("Internal") };
  const period = (d: number) => (d === 30 ? t("Last 30 days") : d === 90 ? t("Last 90 days") : d === 365 ? t("Last 12 months") : t("All time"));
  const showValue = rows.some((r) => r.value_in !== null);
  const right = { textAlign: "right" } as const;
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Inventory"), href: "/inventory" }, { label: `${t("Moves analysis")}: ${names[by]}` }]}>
        <p className="toolbar">{PERIODS.map((d) => <Link key={d} href={`/inventory/analysis/${by}${d ? `?days=${d}` : ""}`} className={`chip${days === d ? " on" : ""}`}>{period(d)}</Link>)}</p>
      </ControlPanel>
      <div className="scroll"><table className="data">
        <thead><tr><th>{names[by]}</th><th style={right}>{t("Received")}</th><th style={right}>{t("Issued")}</th><th style={right}>{t("Net")}</th>{showValue && <><th style={right}>{t("Value in")}</th><th style={right}>{t("Value out")}</th></>}</tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.key}><td>{by === "source" ? kind[r.label] ?? r.label : r.label}</td><td className="num" style={right}>{Number(r.received)}</td><td className="num" style={right}>{Number(r.issued)}</td><td className="num" style={right}><b>{Number(r.net)}</b></td>{showValue && <><td className="num" style={right}>{r.value_in}</td><td className="num" style={right}>{r.value_out}</td></>}</tr>)}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("Nothing matches.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
