import Link from "next/link";
import { notFound } from "next/navigation";
import { publicShop } from "@modules/shop/service";
import { getT } from "@/i18n/server";
import { findTenantId } from "@/platform/tenants";
import { cartTotals, setQtyAction } from "../cart";

export const dynamic = "force-dynamic";

export default async function CartPage({ params }: { params: Promise<{ company: string }> }) {
  const { company } = await params;
  const t = await getT();
  const tenantId = await findTenantId(company);
  const shop = await publicShop(tenantId);
  if (!tenantId || !shop) notFound();
  const c = (await cartTotals(company))!;
  const right = { textAlign: "right" } as const;
  return (
    <main style={{ maxWidth: 760 }}>
      <h1>{t("Your cart")}</h1>
      {c.problems.length > 0 && <p className="badge warn msg" role="status">{t(c.problems[0]!)}</p>}
      {c.lines.length === 0 ? <p className="muted">{t("Your cart is empty.")} <Link href={`/w/${company}/shop`}>{t("Keep shopping")}</Link></p> : (
        <>
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Item")}</th><th style={right}>{t("Price")}</th><th style={right}>{t("Quantity")}</th><th style={right}>{t("Total")}</th></tr></thead>
            <tbody>{c.lines.map((l) => (
              <tr key={l.productId}><td>{l.name}</td><td className="num" style={right}>{Number(l.unit).toFixed(2)}</td>
                <td style={right}><form action={setQtyAction} className="inline-row" style={{ justifyContent: "flex-end" }}><input type="hidden" name="company" value={company} /><input type="hidden" name="productId" value={l.productId} /><input type="number" name="qty" defaultValue={l.qty} min={0} max={1000} aria-label={t("Quantity")} style={{ width: 70 }} /><button className="btn ghost small">{t("Update")}</button></form></td>
                <td className="num" style={right}>{l.total}</td></tr>
            ))}</tbody>
          </table></div>
          <dl className="till-totals num" style={{ maxWidth: 320, marginLeft: "auto" }}>
            <div><dt>{t("Subtotal")}</dt><dd>{c.subtotal}</dd></div>
            {Number(c.delivery) > 0 && <div><dt>{t("Delivery")}</dt><dd>{c.delivery}</dd></div>}
            {Number(shop.tax_rate) > 0 && <div><dt>{t("VAT {rate}%", { rate: Number(shop.tax_rate) })}</dt><dd>{c.tax}</dd></div>}
            <div className="big"><dt>{t("Total")}</dt><dd>{c.total}</dd></div>
          </dl>
          <p style={{ textAlign: "right" }}><Link className="btn" href={`/w/${company}/shop/checkout`}>{t("Check out")}</Link> <Link className="btn ghost" href={`/w/${company}/shop`}>{t("Keep shopping")}</Link></p>
          {Number(shop.min_order) > 0 && <p className="muted">{t("The smallest order is {amount}.", { amount: shop.min_order })}</p>}
        </>
      )}
    </main>
  );
}
