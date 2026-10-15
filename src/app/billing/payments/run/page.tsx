import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listJournals } from "@modules/accounting/service";
import { listInvoices } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { batchPayAction } from "../../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function PaymentRun({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const kind = (await searchParams).kind === "in" ? "in" : "out";
  const s = await requireSession();
  if (!(await userCan(s, "billing.payment", "pay"))) notFound();
  const [{ rows }, journals, outlets] = await Promise.all([
    listInvoices(s, { kinds: [kind === "in" ? "out_invoice" : "in_bill"], unpaidOnly: true, pageSize: 200 }),
    listJournals(s),
    outletChoices(s, catalogue, "billing.payment", "create"),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/billing/payments">← Payments</Link></nav>
      <h1>{kind === "in" ? "Collect several invoices" : "Pay several bills"}</h1>
      <p className="lead">Tick what you are {kind === "in" ? "collecting" : "paying"}. One payment is made per {kind === "in" ? "customer" : "supplier"} for exactly what is still owed on the ticked documents.</p>
      <Form action={batchPayAction} submit={kind === "in" ? "Record receipts" : "Record payments"}>
        <input type="hidden" name="kind" value={kind} />
        <div className="scroll"><table className="data">
          <thead><tr><th /><th>Number</th><th>{kind === "in" ? "Customer" : "Supplier"}</th><th>Due</th><th style={right}>Still owed</th></tr></thead>
          <tbody>
            {rows.map((i) => <tr key={i.id}><td><input type="checkbox" name="invoiceIds" value={i.id} aria-label={`Select ${i.number}`} /></td><td>{i.number}</td><td>{i.party_name}</td><td>{i.due_date}</td><td className="num" style={right}>{Number(i.residual).toFixed(2)}</td></tr>)}
            {rows.length === 0 && <tr><td colSpan={5} className="muted">Nothing is waiting to be {kind === "in" ? "collected" : "paid"}.</td></tr>}
          </tbody>
        </table></div>
        <label>Date<input name="date" type="date" defaultValue={today} required /></label>
        <label>Through<select name="journalId">{journals.filter((j) => j.kind === "bank" || j.kind === "cash").map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
        <label>Outlet<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
      </Form>
    </main>
  );
}
