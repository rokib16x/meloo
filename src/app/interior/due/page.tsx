import Link from "next/link";
import { dueInstallments } from "@modules/interior/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { invoiceAction } from "../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Due() {
  const s = await requireSession();
  const rows = await orNotFound(dueInstallments(s));
  const canInvoice = await userCan(s, "interior.project", "manage");
  return (
    <main>
      <h1>Installments due</h1>
      <p className="lead">Installments whose moment has come (accepted, phase finished, date reached, or handover) and have not been invoiced yet.</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Project</th><th>Client</th><th>Installment</th><th>Because</th><th style={right}>Amount (before tax)</th><th /></tr></thead>
        <tbody>
          {rows.map((i) => (
            <tr key={i.id}>
              <td><Link href={`/interior/projects/${i.project_id}`}>{i.project_number}</Link> {i.project_name}</td><td>{i.client_name}</td><td>{i.label}</td>
              <td>{i.trigger === "acceptance" ? "Quotation accepted" : i.trigger === "phase_done" ? `${i.phase_name} finished` : i.trigger === "date" ? `Date ${i.due_on}` : "Handover"}</td>
              <td className="num" style={right}><strong>{i.amount}</strong></td>
              <td>{canInvoice && <Form action={invoiceAction} submit="Draft invoice" className=""><input type="hidden" name="id" value={i.id} /></Form>}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">Nothing is due.</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
