import Link from "next/link";
import { RecordExtras } from "../../../ui/record-extras";
import { notFound } from "next/navigation";
import { getProduct, listCategories, listUnits, productAccess } from "@modules/catalog/service";
import { requireSession } from "@/platform/auth/next";
import { NotFoundError } from "@/platform/data/crud";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { deleteProductAction } from "../../actions";
import { ProductForm } from "../../product-form";

export const dynamic = "force-dynamic";

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const product = await getProduct(s, id).catch((e) => {
    if (e instanceof NotFoundError || e?.name === "ForbiddenError" || /invalid input syntax/.test(String(e?.message))) notFound();
    throw e;
  });
  const [categories, { units }, canEdit, canDelete, access] = await Promise.all([listCategories(s), listUnits(s), userCan(s, "catalog.product", "write"), userCan(s, "catalog.product", "delete"), productAccess(s)]);
  return (
    <main style={{ maxWidth: 560 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/catalog/products">← Products</Link></nav>
      <h1>{product.name}</h1>
      <div className="card"><ProductForm product={product} units={units} categories={categories} readOnly={!canEdit} access={access} /></div>
      {canDelete && (
        <>
          <h2>Delete product</h2>
          <div className="card">
            <p className="muted">Products used in orders or stock can&apos;t be deleted; mark them inactive instead.</p>
            <Form action={deleteProductAction} submit="Delete product">
              <input type="hidden" name="id" value={product.id} />
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
                <input type="checkbox" name="confirm" value="yes" /> I want to delete this product.
              </label>
            </Form>
          </div>
        </>
      )}
          <RecordExtras session={s} entity="catalog.product" recordId={id} />
    </main>
  );
}
