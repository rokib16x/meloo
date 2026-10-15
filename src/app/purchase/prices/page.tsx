import { listProducts } from "@modules/catalog/service";
import { listParties } from "@modules/contacts/service";
import { listVendorPrices } from "@modules/purchase/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { removeVendorPriceAction, setVendorPriceAction } from "../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function VendorPrices() {
  const s = await requireSession();
  const rows = await orNotFound(listVendorPrices(s));
  const canEdit = await userCan(s, "purchase.vendorprice", "create");
  const [suppliers, products] = canEdit ? await Promise.all([listParties(s, { role: "supplier", pageSize: 300 }), listProducts(s, { pageSize: 500 })]) : [{ rows: [] }, { rows: [] }];
  return (
    <main>
      <h1>Supplier prices</h1>
      <p className="lead">What each supplier charges for a product, from which quantity, and how many days they take. "What to buy" uses these to pick the best supplier.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Product</th><th>Supplier</th><th style={right}>From qty</th><th style={right}>Price</th><th style={right}>Days</th><th /></tr></thead>
        <tbody>
          {rows.map((v) => <tr key={v.id}><td>{v.product_name}</td><td>{v.supplier_name}</td><td className="num" style={right}>{Number(v.min_qty)}</td><td className="num" style={right}>{Number(v.price)}</td><td className="num" style={right}>{v.lead_days}</td><td>{canEdit && <form action={removeVendorPriceAction}><input type="hidden" name="id" value={v.id} /><button className="btn ghost" type="submit">Remove</button></form>}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">No supplier prices yet.</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 440, marginTop: 16 }}>
          <Form action={setVendorPriceAction} submit="Save price">
            <label>Supplier<select name="supplierId">{suppliers.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Product<select name="productId">{products.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>From quantity<input name="minQty" inputMode="decimal" defaultValue="1" /></label>
            <label>Price<input name="price" inputMode="decimal" required /></label>
            <label>Days to deliver<input name="leadDays" type="number" min={0} defaultValue={0} /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
