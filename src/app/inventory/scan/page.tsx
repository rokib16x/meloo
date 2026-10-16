import { scanLookup } from "@modules/inventory/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";

export const dynamic = "force-dynamic";

/** For a handheld scanner: the field keeps focus, a scan submits on Enter, and the answer is how much there is and where. */
export default async function ScanPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const r = code ? await orNotFound(scanLookup(s, code)) : null;
  const right = { textAlign: "right" } as const;
  return (
    <main style={{ maxWidth: 640 }}>
      <ControlPanel crumbs={[{ label: t("Inventory"), href: "/inventory" }, { label: t("Scan") }]} />
      <form className="toolbar" action="/inventory/scan" method="get">
        <input name="code" defaultValue={code ?? ""} placeholder={t("Scan or type a barcode, product code or batch number")} aria-label={t("Barcode")} autoFocus autoComplete="off" style={{ minWidth: 320, fontSize: "1.1rem" }} />
        <button className="btn" type="submit">{t("Look up")}</button>
      </form>
      {code && !r && <p role="status" className="badge bad msg">{t("Nothing matches {code}.", { code })}</p>}
      {r && (
        <div className="card">
          <h2>{r.name} <span className="muted mono">{r.sku}</span></h2>
          {r.kind === "lot" && <p className="lead">{t("Batch {lot}", { lot: r.lot_code ?? "" })}{r.expiry_date ? ` · ${t("expires {date}", { date: r.expiry_date })}` : ""}</p>}
          <p className="lead"><b>{Number(r.total)} {r.uom}</b> {t("on hand")}</p>
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Where")}</th><th>{t("Batch")}</th><th>{t("Expiry")}</th><th style={right}>{t("On hand")}</th></tr></thead>
            <tbody>
              {r.stock.map((x, i) => <tr key={i}><td>{x.location_name}</td><td className="mono">{x.lot_code}</td><td>{x.expiry_date}</td><td className="num" style={right}>{Number(x.qty)}</td></tr>)}
              {r.stock.length === 0 && <tr><td colSpan={4} className="muted">{t("None in stock.")}</td></tr>}
            </tbody>
          </table></div>
        </div>
      )}
    </main>
  );
}
