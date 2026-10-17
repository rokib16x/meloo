import { notFound, redirect } from "next/navigation";
import { publicShop } from "@modules/shop/service";
import { getT } from "@/i18n/server";
import { findTenantId } from "@/platform/tenants";
import { Form } from "../../../../ui/form";
import { cartTotals, checkoutAction } from "../cart";

export const dynamic = "force-dynamic";

export default async function CheckoutPage({ params }: { params: Promise<{ company: string }> }) {
  const { company } = await params;
  const t = await getT();
  const tenantId = await findTenantId(company);
  const shop = await publicShop(tenantId);
  if (!tenantId || !shop) notFound();
  const c = (await cartTotals(company))!;
  if (c.lines.length === 0) redirect(`/w/${company}/shop/cart`);
  return (
    <main style={{ maxWidth: 560 }}>
      <h1>{t("Check out")}</h1>
      <p className="lead">{t("{n} items, total {total}", { n: c.lines.reduce((n, l) => n + l.qty, 0), total: c.total })}</p>
      <div className="card"><Form action={checkoutAction} submit={t("Place the order")}>
        <input type="hidden" name="company" value={company} />
        <label>{t("Your name")}<input name="name" required maxLength={120} autoComplete="name" /></label>
        <label>{t("Email")}<input name="email" type="email" required maxLength={200} autoComplete="email" /></label>
        <label>{t("Phone")}<input name="phone" required maxLength={40} autoComplete="tel" /></label>
        <label>{t("Delivery address")}<textarea name="address" rows={3} required maxLength={300} autoComplete="street-address" /></label>
        <label>{t("A note for us (optional)")}<input name="note" maxLength={500} /></label>
        <fieldset><legend>{t("How will you pay?")}</legend>
          {shop.online_payment && <label className="inline"><input type="radio" name="pay" value="online" defaultChecked /> {t("Pay online now")}</label>}
          {shop.pay_on_delivery && <label className="inline"><input type="radio" name="pay" value="cash_on_delivery" defaultChecked={!shop.online_payment} /> {t("Cash on delivery")}</label>}
        </fieldset>
        <div aria-hidden="true" style={{ position: "absolute", left: "-9999px" }}><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
      </Form></div>
    </main>
  );
}
