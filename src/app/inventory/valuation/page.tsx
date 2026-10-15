import { stockValuation } from "@modules/inventory/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound } from "../../ui/can";

export const dynamic = "force-dynamic";

export default async function ValuationPage() {
  const s = await requireSession();
  const rows = await orNotFound(stockValuation(s));
  return (
    <main>
      <h1>Stock value</h1>
      <p className="lead">The company&apos;s own stock at cost. Stock held for clients is not included.</p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Product</th><th style={{ textAlign: "right" }}>Quantity</th><th style={{ textAlign: "right" }}>Average cost</th><th style={{ textAlign: "right" }}>Value</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.product_id}>
                <td>{r.name} <span className="muted mono">{r.sku}</span></td>
                <td className="num" style={{ textAlign: "right" }}>{Number(r.qty)}</td>
                <td className="num" style={{ textAlign: "right" }}>{r.avg_cost}</td>
                <td className="num" style={{ textAlign: "right" }}>{r.value}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={4} className="muted">No stock value yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
