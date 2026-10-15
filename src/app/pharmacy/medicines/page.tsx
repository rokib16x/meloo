import { listProducts } from "@modules/catalog/service";
import { listMedicines } from "@modules/pharmacy/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { scheduleAction } from "../actions";

export const dynamic = "force-dynamic";
const LABEL = { otc: "Over the counter", rx: "Prescription", controlled: "Controlled" } as const;

export default async function Medicines() {
  const s = await requireSession();
  const meds = await orNotFound(listMedicines(s));
  const canEdit = await userCan(s, "pharmacy.item", "write");
  const goods = canEdit ? (await listProducts(s, { pageSize: 500 })).rows.filter((p) => p.kind === "goods") : [];
  return (
    <main>
      <h1>Medicines</h1>
      <p className="lead">Anything not listed here sells like any other product. Prescription medicine needs a pharmacist and a prescription; controlled medicine is also sold only to the patient on it.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Medicine</th><th>Generic</th><th>Strength</th><th>Form</th><th>Sold as</th></tr></thead>
        <tbody>
          {meds.map((m) => <tr key={m.product_id}><td>{m.name}</td><td>{m.generic_name}</td><td>{m.strength}</td><td>{m.form}</td><td><span className={`badge ${m.schedule === "otc" ? "" : "warn"}`}>{LABEL[m.schedule]}</span></td></tr>)}
          {meds.length === 0 && <tr><td colSpan={5} className="muted">No medicines set up.</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 440, marginTop: 16 }}>
          <h3>Set how a product is sold</h3>
          <Form action={scheduleAction} submit="Save">
            <label>Product<select name="productId">{goods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Sold as<select name="schedule"><option value="otc">Over the counter</option><option value="rx">Prescription</option><option value="controlled">Controlled</option></select></label>
            <label>Generic name<input name="genericName" /></label>
            <label>Strength<input name="strength" placeholder="500 mg" /></label>
            <label>Form<input name="form" placeholder="tablet" /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
