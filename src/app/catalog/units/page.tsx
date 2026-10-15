import Link from "next/link";
import { listCategories, listUnits } from "@modules/catalog/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { addCategoryAction, addUnitAction, deleteCategoryAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function UnitsPage() {
  const s = await requireSession();
  const [{ units, categories: kinds }, cats, canEdit] = await orNotFound(Promise.all([listUnits(s), listCategories(s), userCan(s, "catalog.uom", "create")]));
  return (
    <main>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/catalog/products">← Products</Link></nav>
      <h1>Units and categories</h1>

      <h2>Units</h2>
      <p className="muted">Units of the same kind convert exactly into each other. The base unit of each kind is 1.</p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Kind</th><th>Unit</th><th>Equals (base units)</th></tr></thead>
          <tbody>
            {kinds.flatMap((k) =>
              units.filter((u) => u.category_id === k.id).sort((a, b) => Number(a.ratio) - Number(b.ratio)).map((u) => (
                <tr key={u.id}>
                  <td>{k.name}</td>
                  <td>{u.name} {u.is_base && <span className="chip">Base</span>}</td>
                  <td className="num">{Number(u.ratio)}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 480, marginTop: 16 }}>
          <Form action={addUnitAction} submit="Add unit">
            <label>
              Kind
              <select name="categoryId">
                {kinds.map((k) => (
                  <option key={k.id} value={k.id}>{k.name}</option>
                ))}
              </select>
            </label>
            <label>
              Name (for example: carton 10kg)
              <input name="name" required />
            </label>
            <label>
              Equals how many base units?
              <input name="ratio" inputMode="decimal" required placeholder="10" />
            </label>
          </Form>
        </div>
      )}

      <h2>Product categories</h2>
      <div className="chips" style={{ marginBottom: 16 }}>
        {cats.map((c) => (
          <span className="chip" key={c.id}>{c.name}</span>
        ))}
        {cats.length === 0 && <span className="muted">No categories yet.</span>}
      </div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 480 }}>
          <Form action={addCategoryAction} submit="Add category">
            <label>
              Name
              <input name="name" required />
            </label>
          </Form>
          {cats.length > 0 && (
            <Form action={deleteCategoryAction} submit="Delete category">
              <label>
                Delete an unused category
                <select name="id">
                  {cats.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
            </Form>
          )}
        </div>
      )}
    </main>
  );
}
