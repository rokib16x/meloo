import { catalogue } from "@modules/index";
import { requireGroup } from "@/platform/auth/next";
import { listFields } from "@/platform/customfields/service";
import { Form } from "../../ui/form";
import { createFieldAction, toggleFieldAction } from "../actions";

export const dynamic = "force-dynamic";

const TYPE = { text: "Short text", multiline: "Long text", number: "Number", date: "Date", boolean: "Yes / no", select: "Choice" } as const;
// Records people attach details to. Each is an entity of an installed app.
const KINDS: [string, string][] = [
  ["contacts.party", "Contacts (customers and suppliers)"], ["catalog.product", "Products"], ["sales.order", "Sales orders"], ["purchase.order", "Purchase orders"],
  ["billing.invoice", "Invoices and bills"], ["interior.project", "Interior projects"], ["pharmacy.prescription", "Prescriptions"], ["coldstorage.contract", "Cold storage contracts"],
];

export default async function Fields() {
  const s = await requireGroup("base.security_admin");
  const fields = await listFields(s, undefined, { includeInactive: true });
  const installed = KINDS.filter(([e]) => catalogue.entityTable(e));
  return (
    <main>
      <h1>Extra details</h1>
      <p className="lead">Add your own fields to records: a customer&apos;s trade licence number, a product&apos;s shelf life, a project&apos;s site contact. They appear in an &ldquo;Extra details&rdquo; box on each record. Switching a field off hides it and keeps what was entered.</p>
      {installed.map(([entity, label]) => {
        const mine = fields.filter((f) => f.entity === entity);
        return (
          <section key={entity}>
            <h2>{label}</h2>
            <div className="scroll"><table className="data">
              <thead><tr><th>Field</th><th>Kind</th><th>Required</th><th /></tr></thead>
              <tbody>
                {mine.map((f) => (
                  <tr key={f.id} className={f.is_active ? "" : "voided"}>
                    <td>{f.label} <span className="muted mono">{f.key}</span>{f.options.length > 0 && <div className="muted">{f.options.join(" · ")}</div>}</td><td>{TYPE[f.type]}</td><td>{f.required ? "yes" : ""}</td>
                    <td><Form action={toggleFieldAction} submit={f.is_active ? "Switch off" : "Switch on"} className=""><input type="hidden" name="id" value={f.id} /><input type="hidden" name="active" value={f.is_active ? "no" : "yes"} /></Form></td>
                  </tr>
                ))}
                {mine.length === 0 && <tr><td colSpan={4} className="muted">No extra fields yet.</td></tr>}
              </tbody>
            </table></div>
            <details style={{ marginTop: 8 }}>
              <summary>Add a field</summary>
              <div className="card" style={{ maxWidth: 480, marginTop: 8 }}>
                <Form action={createFieldAction} submit="Add field">
                  <input type="hidden" name="entity" value={entity} />
                  <label>Name<input name="label" required placeholder="Trade licence number" /></label>
                  <label>Kind<select name="type">{Object.entries(TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                  <label>Choices (for a choice field, one per line)<textarea name="options" rows={3} /></label>
                  <label>Help text<input name="help" /></label>
                  <label className="checks"><span><input type="checkbox" name="required" /> Required</span></label>
                </Form>
              </div>
            </details>
          </section>
        );
      })}
    </main>
  );
}
