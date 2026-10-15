import Link from "next/link";
import { RecordExtras } from "../../ui/record-extras";
import { PageHeader, StatusBar } from "../../ui/page-header";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listDimensions } from "@modules/accounting/service";
import { listProducts } from "@modules/catalog/service";
import { listParties } from "@modules/contacts/service";
import { listLocations } from "@modules/inventory/service";
import { getSalesOrder } from "@modules/sales/service";
import { listDeliveries } from "@modules/sales_stock/service";
import { requireSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { invoiceOrderAction } from "../../billing/actions";
import { acceptanceFor } from "@modules/sales/share";
import { cancelOrderAction, chooseOptionalAction, saveTemplateAction, shareQuoteAction, confirmOrderAction, createDeliveryAction, deleteDeliveryAction, deleteOrderAction, validateDeliveryAction } from "../actions";
import { OrderForm } from "../order-form";

export const dynamic = "force-dynamic";

export default async function SalesOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const dimensions = await listDimensions(s).catch(() => []); // only when Accounting is installed and readable
  const order = await getSalesOrder(s, id).catch(() => notFound());
  const glue = (await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT 1 FROM module_state WHERE module = 'sales_stock' AND state = 'installed'")).rowCount)) === 1;
  const accepted = await acceptanceFor(s, id).catch(() => null);
  const canTemplate = await userCan(s, "sales.template", "create");
  const [canConfirm, canCancel, canDiscount] = await Promise.all([userCan(s, "sales.order", "confirm"), userCan(s, "sales.order", "cancel"), userCan(s, "sales.order", "discount")]);
  const isDraft = order.status === "draft";
  const billing = (await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT 1 FROM module_state WHERE module = 'sales_billing' AND state = 'installed'")).rowCount)) === 1;
  const canInvoice = billing && (await userCan(s, "billing.invoice", "create")) && (order.status === "confirmed" || order.status === "delivered" || order.status === "done");
  const deliveries = glue ? await listDeliveries(s, id).catch(() => []) : [];
  const places = glue ? (await listLocations(s).catch(() => [])).filter((l) => l.kind === "internal" && l.is_active && !l.owner_party_id) : [];
  const [{ rows: customers }, { rows: products }, outlets] = isDraft
    ? await Promise.all([listParties(s, { role: "customer", pageSize: 200 }), listProducts(s, { pageSize: 500 }), outletChoices(s, catalogue, "sales.order", "create")])
    : [{ rows: [] }, { rows: [] }, []];
  const open = order.status === "confirmed" || order.status === "delivered";
  const remaining = order.lines.filter((l) => l.kind === "goods" && Number(l.qty) > Number(l.qty_delivered));

  return (
    <main style={{ maxWidth: 900 }}>
      <PageHeader printable back={{ href: "/sales", label: "Quotes and orders" }} title={order.number} sub={<>{order.customer_name} · total {order.total} (tax {order.tax_total})</>}
        status={<StatusBar steps={[{ key: "draft", label: "Quote" }, { key: "confirmed", label: "Order" }, { key: "delivered", label: "Delivered" }, { key: "done", label: "Done" }]} current={order.status} cancelled={order.status === "cancelled"} />} />

      {isDraft ? (
        <div className="card"><OrderForm dimensions={dimensions} order={order} customers={customers} products={products} outlets={outlets} canDiscount={canDiscount} /></div>
      ) : (
        <div className="scroll">
          <table className="data">
            <thead><tr><th>Product</th><th style={{ textAlign: "right" }}>Qty</th><th style={{ textAlign: "right" }}>Delivered</th><th style={{ textAlign: "right" }}>Price</th><th style={{ textAlign: "right" }}>Disc.</th><th style={{ textAlign: "right" }}>Tax</th><th style={{ textAlign: "right" }}>Amount</th></tr></thead>
            <tbody>
              {order.lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.product_name} <span className="muted mono">{l.sku}</span></td>
                  <td className="num" style={{ textAlign: "right" }}>{Number(l.qty)}</td>
                  <td className="num" style={{ textAlign: "right" }}>{Number(l.qty_delivered)}</td>
                  <td className="num" style={{ textAlign: "right" }}>{l.unit_price}</td>
                  <td className="num" style={{ textAlign: "right" }}>{Number(l.discount_pct)}%</td>
                  <td className="num" style={{ textAlign: "right" }}>{Number(l.tax_rate)}%</td>
                  <td className="num" style={{ textAlign: "right" }}>{l.line_subtotal}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {accepted && <p role="status" className="badge ok msg">Accepted online by {accepted.name} on {accepted.at.slice(0, 10)}. Confirm it as an order when you are ready.</p>}
      {isDraft && (
        <details style={{ marginTop: 12 }}>
          <summary>Share with the customer</summary>
          <div className="card" style={{ maxWidth: 560 }}>
            <p className="muted">Make a private link they can open without signing in, to read the quote and accept it by typing their name.</p>
            <Form action={shareQuoteAction} submit="Make a link"><input type="hidden" name="orderId" value={order.id} /></Form>
          </div>
        </details>
      )}
      {isDraft && order.lines.some((l) => l.is_optional) && (
        <div className="card" style={{ marginTop: 12 }}>
          <h3>Optional extras on this quote</h3>
          <p className="muted">Not counted in the total. When the customer chooses one, add it. Anything not chosen is dropped when you confirm the order.</p>
          {order.lines.filter((l) => l.is_optional).map((l) => (
            <form key={l.id} action={chooseOptionalAction} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
              <input type="hidden" name="lineId" value={l.id} />
              <span style={{ flex: 1 }}>{l.product_name} × {Number(l.qty)} at {l.unit_price}</span>
              <button className="btn ghost small" type="submit">Customer chose this</button>
            </form>
          ))}
        </div>
      )}
      <div className="toolbar">
        {isDraft && canConfirm && <Form action={confirmOrderAction} submit="Confirm order" className=""><input type="hidden" name="id" value={order.id} /></Form>}
        {order.status === "confirmed" && canCancel && <Form action={cancelOrderAction} submit="Cancel order" className=""><input type="hidden" name="id" value={order.id} /></Form>}
        {isDraft && <Form action={deleteOrderAction} submit="Delete quote" className=""><input type="hidden" name="id" value={order.id} /></Form>}
        {canInvoice && <Form action={invoiceOrderAction} submit="Create invoice for what was delivered" className=""><input type="hidden" name="orderId" value={order.id} /></Form>}
      </div>

      {isDraft && canTemplate && (
        <details style={{ marginTop: 12 }}>
          <summary>Save this quote as a template</summary>
          <div className="card" style={{ maxWidth: 420 }}>
            <Form action={saveTemplateAction} submit="Save template">
              <input type="hidden" name="orderId" value={order.id} />
              <label>Template name<input name="name" required placeholder="Office starter" /></label>
              <label>Valid for (days)<input name="validityDays" type="number" min={1} max={365} /></label>
            </Form>
          </div>
        </details>
      )}

      {glue && open && remaining.length > 0 && places.length > 0 && (
        <>
          <h2>Deliver goods</h2>
          <div className="card">
            <Form action={createDeliveryAction} submit="Draft delivery">
              <input type="hidden" name="orderId" value={order.id} />
              <label>
                From
                <select name="locationId">
                  {places.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
              <label>
                Which batch first?
                <select name="strategy">
                  <option value="fefo">Earliest expiry first (recommended)</option>
                  <option value="fifo">Oldest received first</option>
                </select>
              </label>
              {remaining.map((l) => (
                <label key={l.id}>
                  <input type="hidden" name="lineId" value={l.id} />
                  {l.product_name}: {Number(l.qty) - Number(l.qty_delivered)} still to deliver
                  <input name={`qty:${l.id}`} inputMode="decimal" placeholder="Deliver now" />
                </label>
              ))}
            </Form>
          </div>
        </>
      )}

      {deliveries.length > 0 && (
        <>
          <h2>Deliveries</h2>
          {deliveries.map((d) => (
            <div className="card" key={d.id} style={{ marginBottom: 12 }}>
              <strong>{d.number}</strong> <span className={`badge ${d.status === "done" ? "ok" : "info"}`}>{d.status}</span> <span className="muted">from {d.location_name}</span>
              <ul>
                {d.lines.map((l) => (
                  <li key={l.id}>{l.product_name}: {Number(l.qty)}</li>
                ))}
              </ul>
              {d.status === "draft" && (
                <div className="toolbar">
                  <Form action={validateDeliveryAction} submit="Validate: goods are out" className=""><input type="hidden" name="id" value={d.id} /></Form>
                  <Form action={deleteDeliveryAction} submit="Discard draft" className=""><input type="hidden" name="id" value={d.id} /></Form>
                </div>
              )}
            </div>
          ))}
        </>
      )}
          <RecordExtras session={s} entity="sales.order" recordId={id} />
    </main>
  );
}
