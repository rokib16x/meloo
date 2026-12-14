import { stockReport } from "@modules/inventory/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function StockPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(stockReport(s, { q }));
  const showCost = rows.length > 0 && "unit_cost" in rows[0]!;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Stock") }]} />
      <form className="toolbar" action="/inventory/stock">
        <input name="q" defaultValue={q ?? ""} placeholder={t("Search product, code, barcode or batch")} aria-label={t("Search")} style={{ minWidth: 280 }} />
        <button className="btn ghost" type="submit">{t("Search")}</button>
        <a href="/api/export/stock">{t("Export CSV")}</a>
      </form>
      <div className="scroll">
        <table className="data">
          <thead>
            <tr>
              <th>{t("Product")}</th><th>{t("Where")}</th><th>{t("Batch")}</th><th>{t("Expiry")}</th><th style={{ textAlign: "right" }}>{t("On hand")}</th>
              {showCost && <><th style={{ textAlign: "right" }}>{t("Unit cost")}</th><th style={{ textAlign: "right" }}>{t("Value")}</th></>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>{r.product_name} <span className="muted mono">{r.sku}</span></td>
                <td>{r.location_name}{r.owner_name && <span className="chip" style={{ marginLeft: 6 }}>{t("Owned by {name}", { name: r.owner_name })}</span>}</td>
                <td className="mono">{r.lot_code}</td>
                <td>{r.expiry_date && (r.expiry_date < today ? <span className="badge bad">{r.expiry_date}</span> : r.expiry_date)}</td>
                <td className="num" style={{ textAlign: "right" }}>{Number(r.qty)} {r.uom}</td>
                {showCost && <><td className="num" style={{ textAlign: "right" }}>{r.unit_cost}</td><td className="num" style={{ textAlign: "right" }}>{r.value}</td></>}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={showCost ? 7 : 5} className="muted">{t("No stock yet. Use Receive to add some.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
