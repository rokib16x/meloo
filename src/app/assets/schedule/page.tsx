import { depreciationSchedule } from "@modules/assets/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function SchedulePage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const year = /^\d{4}$/.test(sp.year ?? "") ? Number(sp.year) : new Date().getFullYear();
  const { rows, totals } = await orNotFound(depreciationSchedule(s, year));
  const right = { textAlign: "right" } as const;
  return (
    <main style={{ maxWidth: 960 }}>
      <ControlPanel crumbs={[{ label: t("Fixed assets"), href: "/assets" }, { label: t("Depreciation schedule") }]} />
      <form className="toolbar" method="get"><label className="inline">{t("Year")} <input type="number" name="year" min={1990} max={2200} defaultValue={year} /></label><button className="btn" type="submit">{t("Show")}</button></form>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Asset")}</th><th>{t("Category")}</th><th style={right}>{t("Cost")}</th><th style={right}>{t("Value at the start")}</th><th style={right}>{t("Depreciated in the year")}</th><th style={right}>{t("Value at the end")}</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.id}><td>{r.name} {r.status === "disposed" && <span className="badge">{t("Disposed")}</span>}</td><td>{r.category}</td><td className="num" style={right}>{r.cost}</td><td className="num" style={right}>{r.opening}</td><td className="num" style={right}>{r.depreciation}</td><td className="num" style={right}>{r.closing}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("No assets that year.")}</td></tr>}
        </tbody>
        {rows.length > 0 && <tfoot><tr><td colSpan={2}><b>{t("Total")}</b></td><td className="num" style={right}><b>{totals.cost}</b></td><td className="num" style={right}><b>{totals.opening}</b></td><td className="num" style={right}><b>{totals.depreciation}</b></td><td className="num" style={right}><b>{totals.closing}</b></td></tr></tfoot>}
      </table></div>
    </main>
  );
}
