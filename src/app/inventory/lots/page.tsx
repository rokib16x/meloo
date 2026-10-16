import { lotsOverview } from "@modules/inventory/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function LotsPage({ searchParams }: { searchParams: Promise<{ q?: string; f?: string }> }) {
  const { q, f } = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const onHand = f === "on_hand";
  const rows = await orNotFound(lotsOverview(s, { q, onHand }));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Inventory"), href: "/inventory" }, { label: t("Lots / serial numbers") }]}>
        <form className="toolbar" action="/inventory/lots">
          <input name="q" defaultValue={q ?? ""} placeholder={t("Search lot, product or code")} aria-label={t("Search")} style={{ minWidth: 260 }} />
          <label className="check"><input type="checkbox" name="f" value="on_hand" defaultChecked={onHand} /> {t("On hand")}</label>
          <button className="btn ghost" type="submit">{t("Search")}</button>
        </form>
      </ControlPanel>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Product")}</th><th>{t("Lot number")}</th><th>{t("Received on")}</th><th>{t("Expiry")}</th><th style={{ textAlign: "right" }}>{t("On hand")}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.product_name} <span className="muted mono">{r.sku}</span></td>
                <td className="mono">{r.code}</td>
                <td>{r.received_on}</td>
                <td>{r.expiry_date && (r.expiry_date < today ? <span className="badge bad">{r.expiry_date}</span> : r.expiry_date)}</td>
                <td className="num" style={{ textAlign: "right" }}>{Number(r.on_hand)} {r.uom}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="muted">{t("No lots yet.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
