import { getPrescription } from "@modules/pharmacy/service";
import { RecordExtras } from "../../../ui/record-extras";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../../ui/form";
import { PageHeader, StatusBar } from "../../../ui/page-header";
import { orNotFound, userCan } from "../../../ui/can";
import { voidAction } from "../../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function PrescriptionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const rx = await orNotFound(getPrescription(s, id));
  const canVoid = rx.state === "active" && (await userCan(s, "pharmacy.prescription", "void"));
  return (
    <main style={{ maxWidth: 820 }}>
      <PageHeader back={{ href: "/pharmacy", label: "Prescriptions" }} title={rx.number} sub={<>{rx.patient_name} · {rx.prescriber_name}{rx.prescriber_reg ? ` (${rx.prescriber_reg})` : ""} · written {rx.issued_on}, valid until {rx.valid_until}</>}
        status={<StatusBar steps={[{ key: "active", label: "Open" }, { key: "fulfilled", label: "Fulfilled" }]} current={rx.state === "expired" ? "active" : rx.state} cancelled={rx.state === "void"} />} />
      {rx.state === "expired" && <p className="badge warn msg">This prescription has expired. Nothing more can be dispensed on it.</p>}
      <div className="scroll"><table className="data">
        <thead><tr><th>Medicine</th><th>Directions</th><th style={right}>Prescribed</th><th style={right}>Dispensed</th><th style={right}>Left</th></tr></thead>
        <tbody>{rx.lines.map((l) => <tr key={l.id}><td>{l.product_name}</td><td>{l.directions}</td><td className="num" style={right}>{Number(l.qty_prescribed)}</td><td className="num" style={right}>{Number(l.qty_dispensed)}</td><td className="num" style={right}><strong>{Number(l.remaining)}</strong></td></tr>)}</tbody>
      </table></div>
      <p className="muted">Dispense at the till: choose the patient as the customer, tap the medicine, and pick this prescription.</p>
      {canVoid && (
        <>
          <h2>Cancel this prescription</h2>
          <div className="card" style={{ maxWidth: 420 }}>
            <Form action={voidAction} submit="Cancel prescription"><input type="hidden" name="id" value={id} /><label>Reason<input name="reason" /></label></Form>
          </div>
        </>
      )}
          <RecordExtras session={s} entity="pharmacy.prescription" recordId={id} />
    </main>
  );
}
