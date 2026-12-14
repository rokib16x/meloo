import Link from "next/link";
import { notFound } from "next/navigation";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { userCan } from "../../../ui/can";
import { ImportForm } from "../../../ui/import-form";
import { importProductsAction } from "../../import-actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function ImportProducts() {
  const s = await requireSession();
  const t = await getT();
  if (!(await userCan(s, "catalog.product", "create"))) notFound();
  return (
    <main style={{ maxWidth: 640 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/catalog/products">{t("← Products")}</Link></nav>
      <ControlPanel crumbs={[{ label: t("Import products") }]} />
      <div className="card">
        <ImportForm action={importProductsAction} columns={t("sku, name, unit (required); barcode, kind, category, sale_price, cost, tracking, active")} />
      </div>
      <p className="muted">{t("Each row is checked like the product form. Rows that fail are skipped and listed; the rest are created.")} {t("Need a template? Export your products, then edit the file.")} <a href="/api/export/products">{t("Export CSV")}</a></p>
    </main>
  );
}
