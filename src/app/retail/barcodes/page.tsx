import { listProducts } from "@modules/catalog/service";
import { listBarcodes } from "@modules/retail/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { addBarcodeAction, removeBarcodeAction } from "../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Barcodes() {
  const s = await requireSession();
  const codes = await orNotFound(listBarcodes(s));
  const canEdit = await userCan(s, "retail.barcode", "create");
  const products = canEdit ? (await listProducts(s, { pageSize: 500 })).rows : [];
  return (
    <main>
      <h1>Barcodes</h1>
      <p className="lead">A product's own barcode is set on the product. Add carton and pack barcodes here: scanning one adds the whole pack.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Code</th><th>Product</th><th style={right}>Adds</th><th>Label</th><th /></tr></thead>
        <tbody>
          {codes.map((b) => <tr key={b.id}><td className="mono">{b.code}</td><td>{b.product_name}</td><td className="num" style={right}>{Number(b.pack_qty)}</td><td>{b.label}</td><td>{canEdit && <Form action={removeBarcodeAction} submit="Remove" className=""><input type="hidden" name="id" value={b.id} /></Form>}</td></tr>)}
          {codes.length === 0 && <tr><td colSpan={5} className="muted">No extra barcodes yet.</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 440, marginTop: 16 }}>
          <h3>Add a barcode</h3>
          <Form action={addBarcodeAction} submit="Add barcode">
            <label>Product<select name="productId">{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Code<input name="code" required /></label>
            <label>Adds this many<input name="packQty" inputMode="decimal" defaultValue="1" /></label>
            <label>Label<input name="label" placeholder="Carton of 12" /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
