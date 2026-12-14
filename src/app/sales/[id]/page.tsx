import { Fragment } from "react";
import { CustomFieldsCard } from "../../ui/custom-fields";
import { Attachments } from "../../ui/attachments";
import { StatusBar } from "../../ui/page-header";
import { ControlPanel } from "../../ui/kit/control-panel";
import { StatButtons } from "../../ui/kit/stat-buttons";
import { Chatter } from "../../ui/kit/chatter";
import { PrintButton } from "../../ui/print-button";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listDimensions } from "@modules/accounting/service";
import { listProducts } from "@modules/catalog/service";
import { listParties } from "@modules/contacts/service";
import { listLocations } from "@modules/inventory/service";
import { getSalesOrder, orderMargin } from "@modules/sales/service";
import { creditStatus } from "@modules/sales/credit";
import { listDeliveries } from "@modules/sales_stock/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { withTenant } from "@/platform/db/tx";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { invoiceOrderAction } from "../../billing/actions";
import { acceptanceFor } from "@modules/sales/share";
import { cancelOrderAction, chooseOptionalAction, saveTemplateAction, shareQuoteAction, confirmOrderAction, createDeliveryAction, deleteDeliveryAction, deleteOrderAction, validateDeliveryAction } from "../actions";
import { OrderForm } from "../order-form";
import { RowMenu } from "@/app/ui/kit/dialogs";
import { groupDigits } from "@/app/ui/format";

export const dynamic = "force-dynamic";

export default async function SalesOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const dimensions = await listDimensions(s).catch(() => []); // only when Accounting is installed and readable
  const order = await getSalesOrder(s, id).catch(() => notFound());
  const glue = (await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT 1 FROM module_state WHERE module = 'sales_stock' AND state = 'installed'")).rowCount)) === 1;
  const accepted = await acceptanceFor(s, id).catch(() => null);
  const canTemplate = await userCan(s, "sales.template", "create");
  const [canConfirm, canCancel, canDiscount] = await Promise.all([userCan(s, "sales.order", "confirm"), userCan(s, "sales.order", "cancel"), userCan(s, "sales.order", "discount")]);
  const isDraft = order.status === "draft";
  const [margin, credit] = await Promise.all([orderMargin(s, id).catch(() => null), creditStatus(s, order.customer_id).catch(() => null)]);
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
    <main>
      <ControlPanel crumbs={[{ label: t("Quotes and orders"), href: "/sales" }, { label: order.number }]}>
        <StatButtons stats={[{ label: t("Deliveries"), count: deliveries.length, href: "#deliveries" }, { label: t("Optional extras"), count: order.lines.filter((l) => l.is_optional).length, href: "#extras" }]} />
      </ControlPanel>
      <div className="recbar no-print">
        <div className="toolbar">
          {isDraft && canConfirm && <Form action={confirmOrderAction} submit={t("Confirm order")} className=""><input type="hidden" name="id" value={order.id} /></Form>}
          {canInvoice && <Form action={invoiceOrderAction} submit={t("Create invoice for what was delivered")} className=""><input type="hidden" name="orderId" value={order.id} /></Form>}
          <PrintButton />
          {order.status === "confirmed" && canCancel && <Form action={cancelOrderAction} submit={t("Cancel order")} className="" tone="ghost"><input type="hidden" name="id" value={order.id} /></Form>}
          {isDraft && <RowMenu><Form action={deleteOrderAction} submit={t("Delete quote")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={order.id} /></Form></RowMenu>}
        </div>
        <StatusBar steps={[{ key: "draft", label: t("Quote") }, { key: "confirmed", label: t("Order") }, { key: "delivered", label: t("Delivered") }, { key: "done", label: t("Done") }]} current={order.status} cancelled={order.status === "cancelled"} />
      </div>

      <div className="rec">
      <div>
      <div className="rsheet">
        <h1 className="sheet-title"><small>{isDraft ? t("Quote") : t("Order")}</small>{order.number}</h1>
        {credit && credit.limit !== null && (
          <p className={`badge ${Number(credit.available) < 0 ? "bad" : Number(credit.available) < Number(credit.limit) * 0.2 ? "warn" : "ok"}`} role="status">
            {t("Credit: limit {limit}, owes {exposure}, available {available}", { limit: credit.limit, exposure: credit.exposure, available: credit.available ?? "" })}
          </p>
        )}
        {!isDraft && <div className="fgrid">
          <dl>
            <dt>{t("Customer")}</dt><dd>{order.customer_name}</dd>
            <dt>{t("Total")}</dt><dd className="num">{groupDigits(order.total)}</dd>
          </dl>
          <dl>
            <dt>{t("Order date")}</dt><dd>{order.order_date}</dd>
            {order.valid_until && <><dt>{t("Valid until")}</dt><dd>{order.valid_until}</dd></>}
            {margin && !isDraft && <><dt>{t("Margin")}</dt><dd className="num">{t("{margin} on {revenue} ({pct}%), cost {cost}", { margin: groupDigits(margin.margin), revenue: groupDigits(margin.revenue), pct: margin.marginPct ?? "—", cost: groupDigits(margin.cost) })}</dd></>}
          </dl>
        </div>}
        <div className="stabs" role="presentation"><span className="on">{t("Order lines")}</span></div>
      {isDraft ? (
        <div style={{ paddingTop: 16 }}><OrderForm dimensions={dimensions} order={order} customers={customers} products={products} outlets={outlets} canDiscount={canDiscount} /></div>
      ) : (
        <>
        <div className="scroll">
          <table className="data">
            <thead><tr><th>{t("Product")}</th><th style={{ textAlign: "right" }}>{t("Qty")}</th><th style={{ textAlign: "right" }}>{t("Delivered")}</th><th style={{ textAlign: "right" }}>{t("Price")}</th><th style={{ textAlign: "right" }}>{t("Disc.")}</th><th style={{ textAlign: "right" }}>{t("Tax")}</th><th style={{ textAlign: "right" }}>{t("Amount")}</th></tr></thead>
            <tbody>
              {order.lines.map((l, i) => (
                <Fragment key={l.id}>
                {order.labels.filter((lb) => lb.before === i).map((lb) => <tr key={lb.id} className={`lrow ${lb.kind}`}><td colSpan={7}>{lb.kind === "section" ? <strong>{lb.text}</strong> : <em className="muted">{lb.text}</em>}</td></tr>)}
                <tr>
                  <td>{l.product_name} <span className="muted mono">{l.sku}</span></td>
                  <td className="num" style={{ textAlign: "right" }}>{Number(l.qty)}</td>
                  <td className="num" style={{ textAlign: "right" }}>{Number(l.qty_delivered)}</td>
                  <td className="num" style={{ textAlign: "right" }}>{groupDigits(l.unit_price)}</td>
                  <td className="num" style={{ textAlign: "right" }}>{Number(l.discount_pct)}%</td>
                  <td className="num" style={{ textAlign: "right" }}><span className="badge">{Number(l.tax_rate)}%</span></td>
                  <td className="num" style={{ textAlign: "right" }}>{groupDigits(l.line_subtotal)}</td>
                </tr>
                </Fragment>
              ))}
              {order.labels.filter((lb) => lb.before >= order.lines.length).map((lb) => <tr key={lb.id} className={`lrow ${lb.kind}`}><td colSpan={7}>{lb.kind === "section" ? <strong>{lb.text}</strong> : <em className="muted">{lb.text}</em>}</td></tr>)}
            </tbody>
          </table>
        </div>
        <dl className="totals">
          <div><dt>{t("Untaxed amount")}:</dt><dd>{groupDigits(order.subtotal)}</dd></div>
          <div><dt>{t("Tax")}:</dt><dd>{groupDigits(order.tax_total)}</dd></div>
          <div className="grand"><dt>{t("Total")}:</dt><dd>{groupDigits(order.total)}</dd></div>
        </dl>
        </>
      )}
      </div>

      {accepted && <p role="status" className="badge ok msg">{t("Accepted online by {name} on {date}. Confirm it as an order when you are ready.", { name: accepted.name, date: accepted.at.slice(0, 10) })}</p>}
      {isDraft && (
        <details style={{ marginTop: 12 }}>
          <summary>{t("Share with the customer")}</summary>
          <div className="card" style={{ maxWidth: 560 }}>
            <p className="muted">{t("Make a private link they can open without signing in, to read the quote and accept it by typing their name.")}</p>
            <Form action={shareQuoteAction} submit={t("Make a link")}><input type="hidden" name="orderId" value={order.id} /></Form>
          </div>
        </details>
      )}
      {isDraft && order.lines.some((l) => l.is_optional) && (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 id="extras">{t("Optional extras on this quote")}</h3>
          <p className="muted">{t("Not counted in the total. When the customer chooses one, add it. Anything not chosen is dropped when you confirm the order.")}</p>
          {order.lines.filter((l) => l.is_optional).map((l) => (
            <form key={l.id} action={chooseOptionalAction} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
              <input type="hidden" name="lineId" value={l.id} />
              <span style={{ flex: 1 }}>{t("{product} × {qty} at {price}", { product: l.product_name, qty: Number(l.qty), price: l.unit_price })}</span>
              <button className="btn ghost small" type="submit">{t("Customer chose this")}</button>
            </form>
          ))}
        </div>
      )}

      {isDraft && canTemplate && (
        <details style={{ marginTop: 12 }}>
          <summary>{t("Save this quote as a template")}</summary>
          <div className="card" style={{ maxWidth: 420 }}>
            <Form action={saveTemplateAction} submit={t("Save template")}>
              <input type="hidden" name="orderId" value={order.id} />
              <label>{t("Template name")}<input name="name" required placeholder="Office starter" /></label>
              <label>{t("Valid for (days)")}<input name="validityDays" type="number" min={1} max={365} /></label>
            </Form>
          </div>
        </details>
      )}

      {glue && open && remaining.length > 0 && places.length > 0 && (
        <>
          <h2>{t("Deliver goods")}</h2>
          <div className="card">
            <Form action={createDeliveryAction} submit={t("Draft delivery")}>
              <input type="hidden" name="orderId" value={order.id} />
              <label>
                {t("From")}
                <select name="locationId">
                  {places.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
              <label>
                {t("Which batch first?")}
                <select name="strategy">
                  <option value="fefo">{t("Earliest expiry first (recommended)")}</option>
                  <option value="fifo">{t("Oldest received first")}</option>
                </select>
              </label>
              {remaining.map((l) => (
                <label key={l.id}>
                  <input type="hidden" name="lineId" value={l.id} />
                  {t("{product}: {n} still to deliver", { product: l.product_name, n: Number(l.qty) - Number(l.qty_delivered) })}
                  <input name={`qty:${l.id}`} inputMode="decimal" placeholder={t("Deliver now")} />
                </label>
              ))}
            </Form>
          </div>
        </>
      )}

      {deliveries.length > 0 && (
        <>
          <h2 id="deliveries">{t("Deliveries")}</h2>
          {deliveries.map((d) => (
            <div className="card" key={d.id} style={{ marginBottom: 12 }}>
              <strong>{d.number}</strong> <span className={`badge ${d.status === "done" ? "ok" : "info"}`}>{t(d.status)}</span> <span className="muted">{t("from {place}", { place: d.location_name })}</span>
              <ul>
                {d.lines.map((l) => (
                  <li key={l.id}>{l.product_name}: {Number(l.qty)}</li>
                ))}
              </ul>
              {d.status === "draft" && (
                <div className="toolbar">
                  <Form action={validateDeliveryAction} submit={t("Validate: goods are out")} className=""><input type="hidden" name="id" value={d.id} /></Form>
                  <RowMenu><Form action={deleteDeliveryAction} submit={t("Discard draft")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={d.id} /></Form></RowMenu>
                </div>
              )}
            </div>
          ))}
        </>
      )}
      <CustomFieldsCard session={s} entity="sales.order" recordId={id} />
      <Attachments session={s} entity="sales.order" recordId={id} />
      </div>
      <Chatter session={s} entity="sales.order" recordId={id} />
      </div>
    </main>
  );
}
