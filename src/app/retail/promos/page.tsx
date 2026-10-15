import { listProducts } from "@modules/catalog/service";
import { listPromos } from "@modules/retail/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { createPromoAction, deletePromoAction, togglePromoAction } from "../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Promos() {
  const s = await requireSession();
  const promos = await orNotFound(listPromos(s));
  const canEdit = await userCan(s, "retail.promo", "create");
  const products = canEdit ? (await listProducts(s, { pageSize: 500 })).rows : [];
  return (
    <main>
      <h1>Promotions</h1>
      <p className="lead">A percentage or an amount off one product, for a period, from a minimum quantity. The till applies the best one on top of the price list. A price typed by hand is never changed.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Name</th><th>Product</th><th style={right}>Off</th><th style={right}>From qty</th><th>When</th><th /></tr></thead>
        <tbody>
          {promos.map((p) => (
            <tr key={p.id}>
              <td>{p.name} {!p.is_active && <span className="badge">off</span>}</td><td>{p.product_name}</td>
              <td className="num" style={right}>{p.kind === "percent" ? `${Number(p.value)}%` : Number(p.value)}</td><td className="num" style={right}>{Number(p.min_qty)}</td>
              <td>{p.starts_on || p.ends_on ? `${p.starts_on ?? "…"} to ${p.ends_on ?? "…"}` : "always"}</td>
              <td style={{ whiteSpace: "nowrap" }}>{canEdit && <>
                <form action={togglePromoAction} style={{ display: "inline" }}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="active" value={p.is_active ? "no" : "yes"} /><button className="btn ghost" type="submit">{p.is_active ? "Turn off" : "Turn on"}</button></form>{" "}
                <form action={deletePromoAction} style={{ display: "inline" }}><input type="hidden" name="id" value={p.id} /><button className="btn ghost" type="submit">Delete</button></form></>}</td>
            </tr>
          ))}
          {promos.length === 0 && <tr><td colSpan={6} className="muted">No promotions yet.</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 440, marginTop: 16 }}>
          <h3>New promotion</h3>
          <Form action={createPromoAction} submit="Add promotion">
            <label>Name<input name="name" required placeholder="Eid special" /></label>
            <label>Product<select name="productId">{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Type<select name="kind"><option value="percent">Percent off</option><option value="amount">Amount off each</option></select></label>
            <label>Value<input name="value" inputMode="decimal" required /></label>
            <label>From quantity<input name="minQty" inputMode="decimal" defaultValue="1" /></label>
            <label>Starts on<input type="date" name="startsOn" /></label>
            <label>Ends on<input type="date" name="endsOn" /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
