import Link from "next/link";
import { notFound } from "next/navigation";
import { getTemplate } from "@modules/catalog/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { addValuesAction } from "../../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const { template, variants } = await getTemplate(s, id).catch(() => notFound());
  const canEdit = await userCan(s, "catalog.template", "write");
  return (
    <main style={{ maxWidth: 720 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/catalog/templates">← Templates</Link></nav>
      <h1>{template.name}</h1>
      <p className="lead">{Object.entries(template.attributes).map(([k, v]) => `${k}: ${v.join(", ")}`).join(" · ")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Product</th><th>Code</th><th style={right}>Price</th></tr></thead>
        <tbody>{variants.map((v) => <tr key={v.id}><td><Link href={`/catalog/products/${v.id}`}>{v.name}</Link> {!v.is_active && <span className="badge bad">Inactive</span>}</td><td className="mono">{v.sku}</td><td className="num" style={right}>{v.sale_price}</td></tr>)}</tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ marginTop: 16 }}>
          <h3>Add choices</h3>
          <p className="muted">Add a new size or colour. Only the missing products are created; prices and stock of the others are not touched.</p>
          <Form action={addValuesAction} submit="Add">
            <input type="hidden" name="id" value={template.id} />
            <label>One attribute per line<textarea name="attributes" rows={2} placeholder="Size: XL" required /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
