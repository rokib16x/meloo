import { catalogue } from "@modules/index";
import { getSettings, listShopProducts, listWebOrders } from "@modules/shop/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { withTenant } from "@/platform/db/tx";
import { findTenantSlug } from "@/platform/tenants";
import { outletChoices } from "@/platform/org/outlets";
import { orNotFound, userCan } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { publishAction, saveShopSettingsAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function ShopAdmin({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const [settings, products, orders, canEdit] = await orNotFound(Promise.all([getSettings(s), listShopProducts(s, { q: sp.q }), listWebOrders(s, 20), userCan(s, "shop.setting", "write")]));
  const people = canEdit ? await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT id, name FROM app_user WHERE is_active ORDER BY name")).rows as { id: string; name: string }[]) : [];
  const outlets = canEdit ? await outletChoices(s, catalogue, "sales.order", "create").catch(() => []) : [];
  const services = products.filter((p) => p.kind === "service");
  const slug = await findTenantSlug(s.tenantId);
  const base = process.env.MELOO_BASE_URL ?? "http://localhost:3001";
  const right = { textAlign: "right" } as const;
  return (
    <main style={{ maxWidth: 980 }}>
      <ControlPanel crumbs={[{ label: t("Online shop") }]} />
      <p className="lead">{settings.is_open && slug ? <>{t("Your shop is open at")} <a href={`/w/${slug}/shop`}>{base}/w/{slug}/shop</a></> : t("Your shop is closed. Visitors see nothing until you open it.")}</p>
      {canEdit && (
        <div className="card" style={{ maxWidth: 640 }}><h3>{t("Shop settings")}</h3>
          <Form action={saveShopSettingsAction} submit={t("Save")}>
            <label className="inline"><input type="checkbox" name="isOpen" defaultChecked={settings.is_open} /> {t("The shop is open")}</label>
            <label>{t("Web orders are made as")}<select name="sellerId" defaultValue={settings.seller_id ?? ""}><option value="" />{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>{t("Outlet")}<select name="outletId" defaultValue={settings.outlet_id ?? ""}><option value="" />{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <label>{t("VAT added to prices (%)")}<input name="taxRate" inputMode="decimal" defaultValue={String(Number(settings.tax_rate))} /></label>
            <label>{t("Delivery fee")}<input name="deliveryFee" inputMode="decimal" defaultValue={String(Number(settings.delivery_fee))} /></label>
            <label>{t("Delivery fee is booked to")}<select name="deliveryProductId" defaultValue={settings.delivery_product_id ?? ""}><option value="" />{services.map((p) => <option key={p.product_id} value={p.product_id}>{p.name}</option>)}</select></label>
            <label>{t("Smallest order")}<input name="minOrder" inputMode="decimal" defaultValue={String(Number(settings.min_order))} /></label>
            <label className="inline"><input type="checkbox" name="payOnDelivery" defaultChecked={settings.pay_on_delivery} /> {t("Offer cash on delivery")}</label>
            <label className="inline"><input type="checkbox" name="blockOutOfStock" defaultChecked={settings.block_out_of_stock} /> {t("Don't sell goods that are out of stock")}</label>
            <label>{t("A few words at the top of the shop")}<textarea name="intro" rows={2} maxLength={1000} defaultValue={settings.intro ?? ""} /></label>
          </Form>
        </div>
      )}
      <h2>{t("What is for sale")}</h2>
      <form action="/shop" className="toolbar" role="search"><input name="q" defaultValue={sp.q ?? ""} placeholder={t("Search products")} aria-label={t("Search products")} /><button className="btn ghost">{t("Search")}</button></form>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Product")}</th><th style={right}>{t("Price")}</th><th>{t("On the shop")}</th><th>{t("Headline")}</th><th /></tr></thead>
        <tbody>
          {products.map((p) => (
            <tr key={p.product_id}>
              <td>{p.name} <span className="muted">{p.sku}</span></td><td className="num" style={right}>{Number(p.sale_price).toFixed(2)}</td>
              <td>{p.published ? <span className="badge ok">{t("Yes")}</span> : <span className="badge">{t("No")}</span>}</td>
              <td>{canEdit && <Form action={publishAction} submit={p.published ? t("Update") : t("Put on the shop")} className="inline-row"><input type="hidden" name="productId" value={p.product_id} /><input type="hidden" name="on" value="1" /><input name="headline" defaultValue={p.headline ?? ""} placeholder={t("Headline")} aria-label={t("Headline")} maxLength={200} /></Form>}</td>
              <td>{canEdit && p.published && <Form action={publishAction} submit={t("Take off")} className=""><input type="hidden" name="productId" value={p.product_id} /><input type="hidden" name="on" value="0" /></Form>}</td>
            </tr>
          ))}
          {products.length === 0 && <tr><td colSpan={5} className="muted">{t("No products.")}</td></tr>}
        </tbody>
      </table></div>
      <h2>{t("Recent web orders")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Order")}</th><th>{t("Customer")}</th><th>{t("Phone")}</th><th>{t("Deliver to")}</th><th>{t("Pays")}</th><th style={right}>{t("Total")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>
          {orders.map((o) => <tr key={o.order_id}><td><a href={`/sales/${o.order_id}`}>{o.number}</a></td><td>{o.customer}</td><td>{o.phone}</td><td>{o.address}</td><td>{o.pay_method === "online" ? t("Online") : t("On delivery")}</td><td className="num" style={right}>{o.total}</td><td>{o.status}</td></tr>)}
          {orders.length === 0 && <tr><td colSpan={7} className="muted">{t("No web orders yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
