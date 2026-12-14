import Link from "next/link";
import { dailySales } from "@modules/pos/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

/** Sales details: orders, net sales and VAT per day and outlet for a range of days (this month by default). */
export default async function SalesDetails({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const today = new Date().toISOString().slice(0, 10);
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const from = sp.from && day.test(sp.from) ? sp.from : today.slice(0, 8) + "01";
  const to = sp.to && day.test(sp.to) ? sp.to : today;
  const rows = await orNotFound(dailySales(s, { from, to }));
  const sum = (k: "net" | "tax") => rows.reduce((n, r) => n + Math.round(Number(r[k]) * 100), 0) / 100;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Point of sale"), href: "/pos" }, { label: t("Sales details") }]} />
      <form className="toolbar" action="/pos/reports/sales">
        <label className="inline">{t("From")} <input type="date" name="from" defaultValue={from} /></label>
        <label className="inline">{t("To")} <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn" type="submit">{t("Show")}</button>
        <Link className="btn ghost" href="/pos/reports/sales">{t("This month")}</Link>
      </form>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Day")}</th><th>{t("Outlet")}</th><th style={right}>{t("Orders")}</th><th style={right}>{t("Net sales")}</th><th style={right}>{t("VAT")}</th></tr></thead>
        <tbody>
          {rows.map((d) => <tr key={d.day + d.outlet_id}><td>{d.day}</td><td>{d.outlet_name}</td><td className="num" style={right}>{d.orders}</td><td className="num" style={right}><b>{d.net}</b></td><td className="num" style={right}>{d.tax}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={5} className="muted">{t("No sales in these days.")}</td></tr>}
        </tbody>
        {rows.length > 0 && <tfoot><tr><td colSpan={2}>{t("Total")}</td><td className="num" style={right}>{rows.reduce((n, r) => n + r.orders, 0)}</td><td className="num" style={right}>{sum("net").toFixed(2)}</td><td className="num" style={right}>{sum("tax").toFixed(2)}</td></tr></tfoot>}
      </table></div>
    </main>
  );
}
