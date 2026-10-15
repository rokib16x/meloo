import Link from "next/link";
import { listCategories, listProducts, listUnits } from "@modules/catalog/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../../ui/can";

export const dynamic = "force-dynamic";

type Search = { q?: string; category?: string; inactive?: string; page?: string };

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const page = Math.max(Number(sp.page) || 1, 1);
  const categoryId = /^[0-9a-f-]{36}$/i.test(sp.category ?? "") ? sp.category : undefined;
  const [{ rows, total }, categories, { units }, canAdd] = await orNotFound(
    Promise.all([listProducts(s, { q: sp.q, categoryId, includeInactive: sp.inactive === "1", page }), listCategories(s), listUnits(s), userCan(s, "catalog.product", "create")]),
  );
  const unit = new Map(units.map((u) => [u.id, u.name]));
  const category = new Map(categories.map((c) => [c.id, c.name]));
  const pages = Math.max(Math.ceil(total / 25), 1);
  const link = (p: number) => `/catalog/products?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(categoryId ? { category: categoryId } : {}), ...(sp.inactive ? { inactive: "1" } : {}), page: String(p) })}`;

  return (
    <main>
      <h1>Products</h1>
      <form className="toolbar" action="/catalog/products">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Search name, code or barcode" aria-label="Search" style={{ minWidth: 260 }} />
        <select name="category" defaultValue={categoryId ?? ""} aria-label="Category">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" name="inactive" value="1" defaultChecked={sp.inactive === "1"} /> Show inactive
        </label>
        <button className="btn ghost" type="submit">Search</button>
        {canAdd && <Link className="btn" href="/catalog/products/new">New product</Link>}
        <Link href="/catalog/units">Units and categories</Link>
        {canAdd && <Link href="/catalog/products/import">Import CSV</Link>}
        <a href="/api/export/products">Export CSV</a>
      </form>
      <div className="scroll">
        <table className="data">
          <thead>
            <tr><th>Name</th><th>Code</th><th>Category</th><th>Unit</th><th className="r" style={{ textAlign: "right" }}>Price</th><th>Tracking</th></tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link href={`/catalog/products/${p.id}`}>{p.name}</Link> {!p.is_active && <span className="badge bad">Inactive</span>} {p.kind === "service" && <span className="chip">Service</span>}
                </td>
                <td className="mono">{p.sku}</td>
                <td>{p.category_id ? category.get(p.category_id) : ""}</td>
                <td>{unit.get(p.uom_id)}</td>
                <td className="num" style={{ textAlign: "right" }}>{p.sale_price}</td>
                <td>{p.tracking === "lot_expiry" ? "Batch + expiry" : p.tracking === "lot" ? "Batch" : p.tracking === "serial" ? "Serial" : ""}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={6} className="muted">No products match.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="muted">
        {total} product{total === 1 ? "" : "s"} · page {page} of {pages}{" "}
        {page > 1 && <Link href={link(page - 1)}>← Previous</Link>} {page < pages && <Link href={link(page + 1)}>Next →</Link>}
      </p>
    </main>
  );
}
