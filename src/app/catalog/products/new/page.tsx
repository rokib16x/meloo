import Link from "next/link";
import { notFound } from "next/navigation";
import { listCategories, listUnits, productAccess } from "@modules/catalog/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { userCan } from "../../../ui/can";
import { ProductForm } from "../../product-form";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function NewProduct() {
  const s = await requireSession();
  const t = await getT();
  if (!(await userCan(s, "catalog.product", "create"))) notFound();
  const [categories, { units }] = await Promise.all([listCategories(s), listUnits(s)]);
  return (
    <main style={{ maxWidth: 560 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/catalog/products">{t("← Products")}</Link></nav>
      <ControlPanel crumbs={[{ label: t("New product") }]} />
      <div className="card"><ProductForm units={units} categories={categories} access={await productAccess(s)} /></div>
    </main>
  );
}
