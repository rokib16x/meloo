import Link from "next/link";
import { notFound } from "next/navigation";
import { publicCatalogue, publicShop } from "@modules/shop/service";
import { getT } from "@/i18n/server";
import { findTenantId } from "@/platform/tenants";
import { addToCartAction } from "./cart";

export const dynamic = "force-dynamic";

export default async function ShopPage({ params, searchParams }: { params: Promise<{ company: string }>; searchParams: Promise<{ q?: string }> }) {
  const { company } = await params;
  const sp = await searchParams;
  const t = await getT();
  const tenantId = await findTenantId(company);
  const shop = await publicShop(tenantId);
  if (!tenantId || !shop) notFound();
  const items = await publicCatalogue(tenantId, { q: sp.q });
  return (
    <main>
      <h1>{t("Shop")}</h1>
      {shop.intro && <p className="lead">{shop.intro}</p>}
      <form action={`/w/${company}/shop`} className="toolbar" role="search"><input name="q" defaultValue={sp.q ?? ""} placeholder={t("Search the shop")} aria-label={t("Search the shop")} /><button className="btn ghost">{t("Search")}</button></form>
      <div className="shop-grid-public">
        {items.map((p) => (
          <article className="card" key={p.id}>
            <h3>{p.name}</h3>
            {p.headline && <p className="muted">{p.headline}</p>}
            {p.description && <p>{p.description}</p>}
            <p><b className="num">{Number(p.price).toFixed(2)}</b> {Number(shop.tax_rate) > 0 && <span className="muted">+ {Number(shop.tax_rate)}% {t("VAT")}</span>}</p>
            {shop.block_out_of_stock && p.in_stock === false ? <p className="badge bad">{t("Out of stock")}</p> : (
              <form action={addToCartAction} className="inline-row"><input type="hidden" name="company" value={company} /><input type="hidden" name="productId" value={p.id} /><input type="number" name="qty" defaultValue={1} min={1} max={1000} aria-label={t("Quantity")} style={{ width: 70 }} /><button className="btn">{t("Add to cart")}</button></form>
            )}
          </article>
        ))}
        {items.length === 0 && <p className="muted">{t("Nothing for sale yet.")}</p>}
      </div>
      <p><Link href={`/w/${company}/shop/cart`}>{t("View your cart")}</Link></p>
    </main>
  );
}
