import { stockReport } from "@modules/inventory/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function ExpiryPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const t = await getT();
  const days = Math.min(Math.max(Number((await searchParams).days) || 30, 1), 730);
  const s = await requireSession();
  const rows = await orNotFound(stockReport(s, { expiringWithinDays: days }));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Expiring stock") }]} />
      <form className="toolbar" action="/inventory/expiry">
        <label>{t("Within")} <input name="days" type="number" min={1} max={730} defaultValue={days} style={{ width: 80 }} /> {t("days")}</label>
        <button className="btn ghost" type="submit">{t("Show")}</button>
      </form>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Product")}</th><th>{t("Where")}</th><th>{t("Batch")}</th><th>{t("Expiry")}</th><th style={{ textAlign: "right" }}>{t("On hand")}</th></tr></thead>
          <tbody>
            {[...rows].sort((a, b) => (a.expiry_date ?? "").localeCompare(b.expiry_date ?? "")).map((r, i) => (
              <tr key={i}>
                <td>{r.product_name}</td><td>{r.location_name}</td><td className="mono">{r.lot_code}</td>
                <td>{r.expiry_date! < today ? <span className="badge bad">{t("Expired {date}", { date: r.expiry_date! })}</span> : <span className="badge warn">{r.expiry_date}</span>}</td>
                <td className="num" style={{ textAlign: "right" }}>{Number(r.qty)} {r.uom}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="muted">{t("Nothing expires in this time.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
