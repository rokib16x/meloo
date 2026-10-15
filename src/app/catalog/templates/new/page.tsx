import Link from "next/link";
import { notFound } from "next/navigation";
import { listCategories, listUnits } from "@modules/catalog/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { createTemplateAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function NewTemplate() {
  const s = await requireSession();
  if (!(await userCan(s, "catalog.template", "create"))) notFound();
  const [categories, { units }] = await Promise.all([listCategories(s), listUnits(s)]);
  return (
    <main style={{ maxWidth: 560 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/catalog/templates">← Templates</Link></nav>
      <h1>New template</h1>
      <div className="card">
        <Form action={createTemplateAction} submit="Create the products">
          <label>Name<input name="name" required placeholder="T-shirt" /></label>
          <label>Base code<input name="baseSku" required placeholder="TEE" /><span className="muted">Each product's code is this plus its choices, like TEE-M-RED.</span></label>
          <label>Choices, one attribute per line<textarea name="attributes" rows={3} required placeholder={"Size: S, M, L\\nColour: Red, Blue"} /></label>
          <label>Unit<select name="uomId">{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          <label>Category<select name="categoryId"><option value="">None</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Sale price<input name="salePrice" inputMode="decimal" defaultValue="0" /></label>
          <label>Cost<input name="cost" inputMode="decimal" defaultValue="0" /></label>
          <label>Tracking<select name="tracking"><option value="none">None</option><option value="lot">Batch</option><option value="lot_expiry">Batch and expiry</option><option value="serial">Serial number</option></select></label>
        </Form>
      </div>
    </main>
  );
}
