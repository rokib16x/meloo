import { catalogue } from "@modules/index";
import { listParties } from "@modules/contacts/service";
import { listMedicines } from "@modules/pharmacy/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { PageHeader } from "../../ui/page-header";
import { orNotFound } from "../../ui/can";
import { prescriptionAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewPrescription() {
  const s = await requireSession();
  const t = await getT();
  const meds = await orNotFound(listMedicines(s));
  const patients = (await listParties(s, { pageSize: 200 })).rows;
  const outlets = await outletChoices(s, catalogue, "pharmacy.prescription", "create");
  return (
    <main style={{ maxWidth: 640 }}>
      <PageHeader back={{ href: "/pharmacy", label: t("Prescriptions") }} title={t("Enter a prescription")} sub={t("Copy it as the doctor wrote it. Medicine must already be set up on the Medicines page.")} />
      <div className="card">
        <Form action={prescriptionAction} submit={t("Save prescription")}>
          <label>{t("Patient")}<select name="patientId">{patients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>{t("Prescriber")}<input name="prescriberName" required placeholder="Dr Rao" /></label>
          <label>{t("Registration number")}<input name="prescriberReg" /></label>
          <label>{t("Written on")}<input type="date" name="issuedOn" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
          <label>{t("Valid for (days)")}<input name="validDays" inputMode="numeric" defaultValue="30" /></label>
          <label>{t("Branch")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          {[0, 1, 2, 3].map((i) => (
            <div className="refund-row" key={i}>
              <select name={`med${i}`} aria-label={t("Medicine {n}", { n: i + 1 })}><option value="">{t("Medicine {n}", { n: i + 1 })}</option>{meds.map((m) => <option key={m.product_id} value={m.product_id}>{m.name}{m.strength ? ` ${m.strength}` : ""}</option>)}</select>
              <input name={`qty${i}`} inputMode="decimal" placeholder={t("Quantity")} style={{ width: 100 }} aria-label={t("Quantity {n}", { n: i + 1 })} />
              <input name={`dir${i}`} placeholder={t("Directions")} aria-label={t("Directions {n}", { n: i + 1 })} />
            </div>
          ))}
        </Form>
      </div>
    </main>
  );
}
