import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/platform/auth/next";
import { userCan } from "../../../ui/can";
import { ImportForm } from "../../../ui/import-form";
import { importProductsAction } from "../../import-actions";

export const dynamic = "force-dynamic";

export default async function ImportProducts() {
  const s = await requireSession();
  if (!(await userCan(s, "catalog.product", "create"))) notFound();
  return (
    <main style={{ maxWidth: 640 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/catalog/products">← Products</Link></nav>
      <h1>Import products</h1>
      <div className="card">
        <ImportForm action={importProductsAction} columns="sku, name, unit (required); barcode, kind, category, sale_price, cost, tracking, active" />
      </div>
      <p className="muted">Each row is checked like the product form. Rows that fail are skipped and listed; the rest are created. Need a template? <a href="/api/export/products">Export</a> your products and edit the file.</p>
    </main>
  );
}
