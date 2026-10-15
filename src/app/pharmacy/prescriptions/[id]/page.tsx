import { getPrescription } from "@modules/pharmacy/service";
import { RecordExtras } from "../../../ui/record-extras";
import { getT } from "@/i18n/server";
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
  const t = await getT();
  const rx = await orNotFound(getPrescription(s, id));
  const canVoid = rx.state === "active" && (await userCan(s, "pharmacy.prescription", "void"));
  return (
    <main style={{ maxWidth: 820 }}>
      <PageHeader back={{ href: "/pharmacy", label: t("Prescriptions") }} title={rx.number} sub={t("{patient} · {prescriber} · written {issued}, valid until {valid}", { patient: rx.patient_name, prescriber: rx.prescriber_name + (rx.prescriber_reg ? ` (${rx.prescriber_reg})` : ""), issued: rx.issued_on, valid: rx.valid_until })}
        status={<StatusBar steps={[{ key: "active", label: t("Open") }, { key: "fulfilled", label: t("Fulfilled") }]} current={rx.state === "expired" ? "active" : rx.state} cancelled={rx.state === "void"} />} />
      {rx.state === "expired" && <p className="badge warn msg">{t("This prescription has expired. Nothing more can be dispensed on it.")}</p>}
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Medicine")}</th><th>{t("Directions")}</th><th style={right}>{t("Prescribed")}</th><th style={right}>{t("Dispensed")}</th><th style={right}>{t("Left")}</th></tr></thead>
        <tbody>{rx.lines.map((l) => <tr key={l.id}><td>{l.product_name}</td><td>{l.directions}</td><td className="num" style={right}>{Number(l.qty_prescribed)}</td><td className="num" style={right}>{Number(l.qty_dispensed)}</td><td className="num" style={right}><strong>{Number(l.remaining)}</strong></td></tr>)}</tbody>
      </table></div>
      <p className="muted">{t("Dispense at the till: choose the patient as the customer, tap the medicine, and pick this prescription.")}</p>
      {canVoid && (
        <>
          <h2>{t("Cancel this prescription")}</h2>
          <div className="card" style={{ maxWidth: 420 }}>
            <Form action={voidAction} submit={t("Cancel prescription")}><input type="hidden" name="id" value={id} /><label>{t("Reason")}<input name="reason" /></label></Form>
          </div>
        </>
      )}
          <RecordExtras session={s} entity="pharmacy.prescription" recordId={id} />
    </main>
  );
}
