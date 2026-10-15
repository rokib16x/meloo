import { reorderReport } from "@modules/inventory/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { loadPickers, ProductSelect } from "../pickers";
import { removeReorderAction, setReorderAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function ReorderPage() {
  const s = await requireSession();
  const [rows, canEdit, pick] = await orNotFound(Promise.all([reorderReport(s), userCan(s, "inventory.reorder", "write"), loadPickers(s)]));
  const low = rows.filter((r) => Number(r.short_by) > 0);
  return (
    <main>
      <h1>Reorder</h1>
      <p className="muted">{low.length ? `${low.length} product${low.length === 1 ? " is" : "s are"} below the minimum.` : "Nothing is below its minimum."}</p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Product</th><th style={{ textAlign: "right" }}>On hand</th><th style={{ textAlign: "right" }}>Minimum</th><th style={{ textAlign: "right" }}>Order</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.product_id}>
                <td>{r.name} <span className="muted mono">{r.sku}</span></td>
                <td className="num" style={{ textAlign: "right" }}>{Number(r.on_hand)} {r.uom}</td>
                <td className="num" style={{ textAlign: "right" }}>{Number(r.min_qty)}</td>
                <td className="num" style={{ textAlign: "right" }}>{Number(r.reorder_qty) > 0 ? Number(r.reorder_qty) : Number(r.short_by) > 0 ? Number(r.short_by) : ""}</td>
                <td>
                  {Number(r.short_by) > 0 ? <span className="badge bad">Low, short by {Number(r.short_by)}</span> : <span className="badge ok">OK</span>}{" "}
                  {canEdit && (
                    <form action={removeReorderAction} style={{ display: "inline" }}>
                      <input type="hidden" name="productId" value={r.product_id} />
                      <button className="btn ghost" type="submit">Remove</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="muted">No reorder points yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <>
          <h2>Set a reorder point</h2>
          <div className="card" style={{ maxWidth: 460 }}>
            <Form action={setReorderAction} submit="Save">
              <ProductSelect products={pick.products} />
              <label>Minimum on hand<input name="minQty" inputMode="decimal" required /></label>
              <label>Order quantity (optional)<input name="reorderQty" inputMode="decimal" /></label>
            </Form>
          </div>
        </>
      )}
    </main>
  );
}
