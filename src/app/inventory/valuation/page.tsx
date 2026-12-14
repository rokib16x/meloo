import { stockValuation } from "@modules/inventory/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function ValuationPage() {
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(stockValuation(s));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Stock value") }]} />
      <p className="lead">{t("The company's own stock at cost. Stock held for clients is not included.")}</p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Product")}</th><th style={{ textAlign: "right" }}>{t("Quantity")}</th><th style={{ textAlign: "right" }}>{t("Average cost")}</th><th style={{ textAlign: "right" }}>{t("Value")}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.product_id}>
                <td>{r.name} <span className="muted mono">{r.sku}</span></td>
                <td className="num" style={{ textAlign: "right" }}>{Number(r.qty)}</td>
                <td className="num" style={{ textAlign: "right" }}>{r.avg_cost}</td>
                <td className="num" style={{ textAlign: "right" }}>{r.value}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={4} className="muted">{t("No stock value yet.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
