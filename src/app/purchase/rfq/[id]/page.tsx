import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { getRfq } from "@modules/purchase/rfq";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { awardRfqAction, cancelRfqAction, recordQuoteAction } from "../../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function RfqPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const v = await getRfq(s, id).catch(() => notFound());
  const open = v.rfq.status === "open";
  const [canEdit, canAward] = await Promise.all([userCan(s, "purchase.rfq", "write"), userCan(s, "purchase.order", "create")]);
  const outlets = open && canAward ? await outletChoices(s, catalogue, "purchase.order", "create").catch(() => []) : [];
  return (
    <main style={{ maxWidth: 900 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/purchase/rfq">← {t("Price requests")}</Link></nav>
      <h1>{v.rfq.number} <span className="badge info">{t(v.rfq.status)}</span></h1>
      {v.rfq.note && <p className="lead">{v.rfq.note}</p>}
      {sp.error && <p role="alert" className="badge bad msg">{sp.error}</p>}
      {v.rfq.order_id && <p><Link href={`/purchase/${v.rfq.order_id}`}>{t("Open the draft order")}</Link></p>}
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Product")}</th><th style={right}>{t("Quantity")}</th>{v.suppliers.map((x) => <th key={x.id} style={right}>{x.name}</th>)}</tr></thead>
        <tbody>
          {v.lines.map((l) => <tr key={l.id}><td>{l.name} <span className="muted mono">{l.sku}</span></td><td className="num" style={right}>{Number(l.qty)}</td>{v.suppliers.map((x) => <td key={x.id} className="num" style={right}>{x.prices[l.id] !== undefined ? Number(x.prices[l.id]) : "—"}</td>)}</tr>)}
          <tr><td colSpan={2}><strong>{t("Total")}</strong></td>{v.suppliers.map((x) => <td key={x.id} className="num" style={right}>{x.total === null ? <span className="muted">{t("incomplete")}</span> : <strong>{x.total} {x.best && <span className="badge ok">{t("best")}</span>}</strong>}</td>)}</tr>
          {open && canAward && (
            <tr><td colSpan={2} />{v.suppliers.map((x) => (
              <td key={x.id} style={right}>{x.complete && (
                <form action={awardRfqAction} style={{ display: "grid", gap: 4 }}>
                  <input type="hidden" name="rfqId" value={v.rfq.id} /><input type="hidden" name="supplierId" value={x.id} />
                  <select name="outletId" aria-label={t("Outlet")}>{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
                  <button className="btn" type="submit">{t("Order from them")}</button>
                </form>
              )}</td>
            ))}</tr>
          )}
        </tbody>
      </table></div>
      {open && canEdit && (
        <>
          <h2>{t("Enter what a supplier answered")}</h2>
          {v.suppliers.map((x) => (
            <div className="card" key={x.id} style={{ marginBottom: 12 }}>
              <h3>{x.name}</h3>
              <Form action={recordQuoteAction} submit={t("Save prices")}>
                <input type="hidden" name="rfqId" value={v.rfq.id} /><input type="hidden" name="supplierId" value={x.id} />
                {v.lines.map((l) => <label key={l.id}>{l.name} ({Number(l.qty)})<input name={`price_${l.id}`} inputMode="decimal" defaultValue={x.prices[l.id] !== undefined ? String(Number(x.prices[l.id])) : ""} placeholder={t("Price each")} /></label>)}
              </Form>
            </div>
          ))}
          <form action={cancelRfqAction}><input type="hidden" name="rfqId" value={v.rfq.id} /><button className="btn ghost" type="submit">{t("Cancel this request")}</button></form>
        </>
      )}
    </main>
  );
}
