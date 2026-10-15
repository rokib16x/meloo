import { catalogue } from "@modules/index";
import { requireGroup } from "@/platform/auth/next";
import { listFields } from "@/platform/customfields/service";
import { Form } from "../../ui/form";
import { createFieldAction, toggleFieldAction } from "../actions";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";

const TYPE = { text: "Short text", multiline: "Long text", number: "Number", date: "Date", boolean: "Yes / no", select: "Choice" } as const;
// Records people attach details to. Each is an entity of an installed app.
const KINDS: [string, string][] = [
  ["contacts.party", "Contacts (customers and suppliers)"], ["catalog.product", "Products"], ["sales.order", "Sales orders"], ["purchase.order", "Purchase orders"],
  ["billing.invoice", "Invoices and bills"], ["interior.project", "Interior projects"], ["pharmacy.prescription", "Prescriptions"], ["coldstorage.contract", "Cold storage contracts"],
];

export default async function Fields() {
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  const fields = await listFields(s, undefined, { includeInactive: true });
  const installed = KINDS.filter(([e]) => catalogue.entityTable(e));
  return (
    <main>
      <h1>{t("Extra details")}</h1>
      <p className="lead">{t("Add your own fields to records: a customer's trade licence number, a product's shelf life, a project's site contact. They appear in an “Extra details” box on each record. Switching a field off hides it and keeps what was entered.")}</p>
      {installed.map(([entity, label]) => {
        const mine = fields.filter((f) => f.entity === entity);
        return (
          <section key={entity}>
            <h2>{t(label)}</h2>
            <div className="scroll"><table className="data">
              <thead><tr><th>{t("Field")}</th><th>{t("Kind")}</th><th>{t("Required")}</th><th /></tr></thead>
              <tbody>
                {mine.map((f) => (
                  <tr key={f.id} className={f.is_active ? "" : "voided"}>
                    <td>{f.label} <span className="muted mono">{f.key}</span>{f.options.length > 0 && <div className="muted">{f.options.join(" · ")}</div>}</td><td>{t(TYPE[f.type])}</td><td>{f.required ? t("yes") : ""}</td>
                    <td><Form action={toggleFieldAction} submit={f.is_active ? t("Switch off") : t("Switch on")} className=""><input type="hidden" name="id" value={f.id} /><input type="hidden" name="active" value={f.is_active ? "no" : "yes"} /></Form></td>
                  </tr>
                ))}
                {mine.length === 0 && <tr><td colSpan={4} className="muted">{t("No extra fields yet.")}</td></tr>}
              </tbody>
            </table></div>
            <details style={{ marginTop: 8 }}>
              <summary>{t("Add a field")}</summary>
              <div className="card" style={{ maxWidth: 480, marginTop: 8 }}>
                <Form action={createFieldAction} submit={t("Add field")}>
                  <input type="hidden" name="entity" value={entity} />
                  <label>{t("Name")}<input name="label" required placeholder={t("Trade licence number")} /></label>
                  <label>{t("Kind")}<select name="type">{Object.entries(TYPE).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></label>
                  <label>{t("Choices (for a choice field, one per line)")}<textarea name="options" rows={3} /></label>
                  <label>{t("Help text")}<input name="help" /></label>
                  <label className="checks"><span><input type="checkbox" name="required" /> {t("Required")}</span></label>
                </Form>
              </div>
            </details>
          </section>
        );
      })}
    </main>
  );
}
