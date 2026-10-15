import { catalogue } from "@modules/index";
import { listParties } from "@modules/contacts/service";
import { listMedicines } from "@modules/pharmacy/service";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { PageHeader } from "../../ui/page-header";
import { orNotFound } from "../../ui/can";
import { prescriptionAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewPrescription() {
  const s = await requireSession();
  const meds = await orNotFound(listMedicines(s));
  const patients = (await listParties(s, { pageSize: 200 })).rows;
  const outlets = await outletChoices(s, catalogue, "pharmacy.prescription", "create");
  return (
    <main style={{ maxWidth: 640 }}>
      <PageHeader back={{ href: "/pharmacy", label: "Prescriptions" }} title="Enter a prescription" sub="Copy it as the doctor wrote it. Medicine must already be set up on the Medicines page." />
      <div className="card">
        <Form action={prescriptionAction} submit="Save prescription">
          <label>Patient<select name="patientId">{patients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>Prescriber<input name="prescriberName" required placeholder="Dr Rao" /></label>
          <label>Registration number<input name="prescriberReg" /></label>
          <label>Written on<input type="date" name="issuedOn" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
          <label>Valid for (days)<input name="validDays" inputMode="numeric" defaultValue="30" /></label>
          <label>Branch<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          {[0, 1, 2, 3].map((i) => (
            <div className="refund-row" key={i}>
              <select name={`med${i}`} aria-label={`Medicine ${i + 1}`}><option value="">Medicine {i + 1}</option>{meds.map((m) => <option key={m.product_id} value={m.product_id}>{m.name}{m.strength ? ` ${m.strength}` : ""}</option>)}</select>
              <input name={`qty${i}`} inputMode="decimal" placeholder="Quantity" style={{ width: 100 }} aria-label={`Quantity ${i + 1}`} />
              <input name={`dir${i}`} placeholder="Directions" aria-label={`Directions ${i + 1}`} />
            </div>
          ))}
        </Form>
      </div>
    </main>
  );
}
