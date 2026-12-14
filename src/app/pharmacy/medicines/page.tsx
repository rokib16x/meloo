import { listProducts } from "@modules/catalog/service";
import { listMedicines } from "@modules/pharmacy/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { scheduleAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function Medicines() {
  const s = await requireSession();
  const t = await getT();
  const LABEL = { otc: t("Over the counter"), rx: t("Prescription"), controlled: t("Controlled") } as const;
  const meds = await orNotFound(listMedicines(s));
  const canEdit = await userCan(s, "pharmacy.item", "write");
  const goods = canEdit ? (await listProducts(s, { pageSize: 500 })).rows.filter((p) => p.kind === "goods") : [];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Medicines") }]} />
      <p className="lead">{t("Anything not listed here sells like any other product. Prescription medicine needs a pharmacist and a prescription; controlled medicine is also sold only to the patient on it.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Medicine")}</th><th>{t("Generic")}</th><th>{t("Strength")}</th><th>{t("Form")}</th><th>{t("Sold as")}</th></tr></thead>
        <tbody>
          {meds.map((m) => <tr key={m.product_id}><td>{m.name}</td><td>{m.generic_name}</td><td>{m.strength}</td><td>{m.form}</td><td><span className={`badge ${m.schedule === "otc" ? "" : "warn"}`}>{LABEL[m.schedule]}</span></td></tr>)}
          {meds.length === 0 && <tr><td colSpan={5} className="muted">{t("No medicines set up.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 440, marginTop: 16 }}>
          <h3>{t("Set how a product is sold")}</h3>
          <Form action={scheduleAction} submit={t("Save")}>
            <label>{t("Product")}<select name="productId">{goods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>{t("Sold as")}<select name="schedule"><option value="otc">{t("Over the counter")}</option><option value="rx">{t("Prescription")}</option><option value="controlled">{t("Controlled")}</option></select></label>
            <label>{t("Generic name")}<input name="genericName" /></label>
            <label>{t("Strength")}<input name="strength" placeholder="500 mg" /></label>
            <label>{t("Form")}<input name="form" placeholder={t("tablet")} /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
