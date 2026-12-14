import Link from "next/link";
import { RecordExtras } from "../../ui/record-extras";
import { PageHeader, StatusBar } from "../../ui/page-header";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listDimensions } from "@modules/accounting/service";
import { listProducts } from "@modules/catalog/service";
import { listParties } from "@modules/contacts/service";
import { listLocations } from "@modules/inventory/service";
import { getPurchaseOrder } from "@modules/purchase/service";
import { listReceipts } from "@modules/purchase_stock/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { withTenant } from "@/platform/db/tx";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { billOrderAction } from "../../billing/actions";
import { cancelOrderAction, confirmOrderAction, createReceiptAction, deleteOrderAction, deleteReceiptAction, validateReceiptAction } from "../actions";
import { OrderForm } from "../order-form";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function PurchaseOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const dimensions = await listDimensions(s).catch(() => []); // only when Accounting is installed and readable
  const order = await getPurchaseOrder(s, id).catch(() => notFound());
  const glue = (await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT 1 FROM module_state WHERE module = 'purchase_stock' AND state = 'installed'")).rowCount)) === 1;
  const [canConfirm, canCancel] = await Promise.all([userCan(s, "purchase.order", "confirm"), userCan(s, "purchase.order", "cancel")]);
  const isDraft = order.status === "draft";
  const billing = (await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT 1 FROM module_state WHERE module = 'purchase_billing' AND state = 'installed'")).rowCount)) === 1;
  const canBill = billing && (await userCan(s, "billing.invoice", "create")) && (order.status === "confirmed" || order.status === "received" || order.status === "done");

  const receipts = glue ? await listReceipts(s, id).catch(() => []) : [];
  const places = glue ? (await listLocations(s).catch(() => [])).filter((l) => l.kind === "internal" && l.is_active) : [];
  const [{ rows: suppliers }, { rows: products }, outlets] = isDraft
    ? await Promise.all([listParties(s, { role: "supplier", pageSize: 200 }), listProducts(s, { pageSize: 500 }), outletChoices(s, catalogue, "purchase.order", "create")])
    : [{ rows: [] }, { rows: [] }, []];
  const open = order.status === "confirmed" || order.status === "received";
  const remaining = order.lines.filter((l) => l.kind === "goods" && Number(l.qty) > Number(l.qty_received));

  return (
    <main>
      <PageHeader printable back={{ href: "/purchase", label: t("Purchase orders") }} title={order.number} sub={<>{order.supplier_name} · {t("total {amount}", { amount: order.total })} ({t("tax {amount}", { amount: order.tax_total })})</>}
        status={<StatusBar steps={[{ key: "draft", label: t("Draft") }, { key: "confirmed", label: t("Ordered") }, { key: "received", label: t("Received") }, { key: "done", label: t("Done") }]} current={order.status} cancelled={order.status === "cancelled"} />} />

      {isDraft ? (
        <div className="card"><OrderForm dimensions={dimensions} order={order} suppliers={suppliers} products={products} outlets={outlets} /></div>
      ) : (
        <div className="scroll">
          <table className="data">
            <thead><tr><th>{t("Product")}</th><th style={{ textAlign: "right" }}>{t("Ordered")}</th><th style={{ textAlign: "right" }}>{t("Received")}</th><th style={{ textAlign: "right" }}>{t("Cost")}</th><th style={{ textAlign: "right" }}>{t("Tax")}</th><th style={{ textAlign: "right" }}>{t("Amount")}</th></tr></thead>
            <tbody>
              {order.lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.product_name} <span className="muted mono">{l.sku}</span></td>
                  <td className="num" style={{ textAlign: "right" }}>{Number(l.qty)}</td>
                  <td className="num" style={{ textAlign: "right" }}>{l.kind === "goods" ? Number(l.qty_received) : "—"}</td>
                  <td className="num" style={{ textAlign: "right" }}>{l.unit_cost}</td>
                  <td className="num" style={{ textAlign: "right" }}>{Number(l.tax_rate)}%</td>
                  <td className="num" style={{ textAlign: "right" }}>{l.line_subtotal}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="toolbar">
        {isDraft && canConfirm && <Form action={confirmOrderAction} submit={t("Confirm order")} className=""><input type="hidden" name="id" value={order.id} /></Form>}
        {order.status === "confirmed" && canCancel && <Form action={cancelOrderAction} submit={t("Cancel order")} className="" tone="ghost"><input type="hidden" name="id" value={order.id} /></Form>}
        {isDraft && <RowMenu><Form action={deleteOrderAction} submit={t("Delete draft")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={order.id} /></Form></RowMenu>}
        {canBill && (
          <Form action={billOrderAction} submit={t("Create bill for what was received")} className="">
            <input type="hidden" name="orderId" value={order.id} />
            <label>{t("Supplier's invoice no.")} <input name="supplierRef" /></label>
          </Form>
        )}
      </div>

      {glue && open && remaining.length > 0 && places.length > 0 && (
        <>
          <h2>{t("Receive goods")}</h2>
          <div className="card">
            <Form action={createReceiptAction} submit={t("Draft receipt")}>
              <input type="hidden" name="orderId" value={order.id} />
              <label>
                {t("Into")}
                <select name="locationId">
                  {places.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
              {remaining.map((l) => (
                <fieldset key={l.id}>
                  <legend>{t("{product}: {n} still to come", { product: l.product_name, n: Number(l.qty) - Number(l.qty_received) })}</legend>
                  <input type="hidden" name="lineId" value={l.id} />
                  <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
                    <label>{t("Received now")}<input name={`qty:${l.id}`} inputMode="decimal" /></label>
                    <label>{t("Batch number")}<input name={`lot:${l.id}`} /></label>
                    <label>{t("Expiry")}<input name={`exp:${l.id}`} type="date" /></label>
                  </div>
                </fieldset>
              ))}
            </Form>
          </div>
        </>
      )}

      {receipts.length > 0 && (
        <>
          <h2>{t("Receipts")}</h2>
          {receipts.map((r) => (
            <div className="card" key={r.id} style={{ marginBottom: 12 }}>
              <strong>{r.number}</strong> <span className={`badge ${r.status === "done" ? "ok" : "info"}`}>{t(r.status)}</span> <span className="muted">{t("into {place}", { place: r.location_name })}</span>
              <ul>
                {r.lines.map((l) => (
                  <li key={l.id}>{l.product_name}: {Number(l.qty)} {l.lot_code && <span className="mono">{t("batch {code}", { code: l.lot_code })}</span>} {l.expiry_date && t("expires {date}", { date: l.expiry_date })}</li>
                ))}
              </ul>
              {r.status === "draft" && (
                <div className="toolbar">
                  <Form action={validateReceiptAction} submit={t("Validate: goods are in")} className=""><input type="hidden" name="id" value={r.id} /></Form>
                  <RowMenu><Form action={deleteReceiptAction} submit={t("Discard draft")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={r.id} /></Form></RowMenu>
                </div>
              )}
            </div>
          ))}
        </>
      )}
          <RecordExtras session={s} entity="purchase.order" recordId={id} />
    </main>
  );
}
