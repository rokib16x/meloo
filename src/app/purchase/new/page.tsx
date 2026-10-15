import Link from "next/link";
import { notFound } from "next/navigation";
import { listProducts } from "@modules/catalog/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { catalogue } from "@modules/index";
import { listDimensions } from "@modules/accounting/service";
import { outletChoices } from "@/platform/org/outlets";
import { userCan } from "../../ui/can";
import { OrderForm } from "../order-form";

export const dynamic = "force-dynamic";

export default async function NewOrder() {
  const s = await requireSession();
  const t = await getT();
  const dimensions = await listDimensions(s).catch(() => []); // only when Accounting is installed and readable
  if (!(await userCan(s, "purchase.order", "create"))) notFound();
  const [{ rows: suppliers }, { rows: products }, outlets] = await Promise.all([
    listParties(s, { role: "supplier", pageSize: 200 }),
    listProducts(s, { pageSize: 500 }),
    outletChoices(s, catalogue, "purchase.order", "create"),
  ]);
  return (
    <main style={{ maxWidth: 820 }}>
      <nav className="crumbs" aria-label={t("Breadcrumb")}><Link href="/purchase">← {t("Purchase orders")}</Link></nav>
      <h1>{t("New purchase order")}</h1>
      {suppliers.length === 0 ? <p className="note">{t("Add a supplier in Contacts first (tick “Supplier”).")}</p> : (
        <div className="card"><OrderForm dimensions={dimensions} suppliers={suppliers} products={products} outlets={outlets} /></div>
      )}
    </main>
  );
}
