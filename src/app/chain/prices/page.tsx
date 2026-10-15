import Link from "next/link";
import { listProducts } from "@modules/catalog/service";
import { listChainOutlets, listGroups, listPricePushes } from "@modules/chain/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { pushDraftAction } from "../actions";

export const dynamic = "force-dynamic";
const BADGE = { draft: "info", pushed: "ok", cancelled: "bad" } as const;

export default async function Pushes() {
  const s = await requireSession();
  const pushes = await orNotFound(listPricePushes(s));
  const canCreate = await userCan(s, "chain.push", "create");
  const [products, outlets, groups] = canCreate ? await Promise.all([listProducts(s, { pageSize: 500 }), listChainOutlets(s), listGroups(s)]) : [{ rows: [] }, [], []];
  return (
    <main>
      <h1>Price pushes</h1>
      <p className="lead">Draft new prices for some outlets, check them, then push. From the start date each outlet's till charges the new price. A price list or a manager's own price still comes first.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Change</th><th>From</th><th>Prices</th><th>Outlets</th><th>Status</th></tr></thead>
        <tbody>
          {pushes.map((p) => <tr key={p.id}><td><Link href={`/chain/prices/${p.id}`}>{p.number}</Link> {p.name}</td><td>{p.effective_from}</td><td>{p.lines.length}</td><td>{p.outlets.length}</td><td><span className={`badge ${BADGE[p.status]}`}>{p.status}</span></td></tr>)}
          {pushes.length === 0 && <tr><td colSpan={5} className="muted">No price changes yet.</td></tr>}
        </tbody>
      </table></div>
      {canCreate && (
        <div className="card" style={{ maxWidth: 620, marginTop: 16 }}>
          <h3>Draft a price change</h3>
          <Form action={pushDraftAction} submit="Save draft">
            <label>Name<input name="name" required placeholder="Winter menu prices" /></label>
            <label>Starts on<input type="date" name="effectiveFrom" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
            <label className="checks"><span><input type="checkbox" name="allOutlets" /> Every outlet</span></label>
            {groups.length > 0 && <fieldset><legend>Groups</legend><div className="checks">{groups.map((g) => <label key={g.id}><span><input type="checkbox" name="groupIds" value={g.id} /> {g.name}</span></label>)}</div></fieldset>}
            <fieldset><legend>Outlets</legend><div className="checks">{outlets.map((o) => <label key={o.outlet_id}><span><input type="checkbox" name="outletIds" value={o.outlet_id} /> {o.name}</span></label>)}</div></fieldset>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div className="refund-row" key={i}>
                <select name={`p${i}`} aria-label={`Product ${i + 1}`}><option value="">Product {i + 1}</option>{products.rows.map((p) => <option key={p.id} value={p.id}>{p.name} ({Number(p.sale_price)})</option>)}</select>
                <input name={`price${i}`} inputMode="decimal" placeholder="New price" style={{ width: 110 }} aria-label={`Price ${i + 1}`} />
              </div>
            ))}
          </Form>
        </div>
      )}
    </main>
  );
}
