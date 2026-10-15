import Link from "next/link";
import { RecordExtras } from "../../ui/record-extras";
import { PageHeader, StatusBar } from "../../ui/page-header";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listDimensions, listJournals } from "@modules/accounting/service";
import { activeCurrencies } from "@modules/accounting/currency";
import { getInvoice, listTaxes, listTerms } from "@modules/billing/service";
import { listProducts } from "@modules/catalog/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { cancelInvoiceAction, deleteInvoiceAction, postInvoiceAction, registerPaymentAction, unapplyAction } from "../actions";
import { InvoiceForm } from "../invoice-form";

export const dynamic = "force-dynamic";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const inv = await getInvoice(s, id).catch(() => notFound());
  const draft = inv.status === "draft";
  const out = inv.kind === "out_invoice" || inv.kind === "out_refund";
  const [canPost, canCancel, canPay, canUnapply] = await Promise.all([userCan(s, "billing.invoice", "post"), userCan(s, "billing.invoice", "cancel"), userCan(s, "billing.payment", "pay"), userCan(s, "billing.payment", "unapply")]);
  const [{ rows: parties }, { rows: products }, outlets, dimensions, journals] = draft
    ? await Promise.all([listParties(s, { role: out ? "customer" : "supplier", pageSize: 300 }), listProducts(s, { pageSize: 500 }), outletChoices(s, catalogue, "billing.invoice", "create"), listDimensions(s).catch(() => []), Promise.resolve([])])
    : [{ rows: [] }, { rows: [] }, [], [], await listJournals(s).catch(() => [])];
  const [taxes, terms, currencies] = draft ? await Promise.all([listTaxes(s, { forKind: out ? "sales" : "purchase" }).catch(() => []), listTerms(s).catch(() => []), activeCurrencies(s).catch(() => [])]) : [[], [], []];
  const open = inv.status === "posted" && Number(inv.residual) > 0 && (inv.kind === "out_invoice" || inv.kind === "in_bill");
  const today = new Date().toISOString().slice(0, 10);
  const title = { out_invoice: "Invoice", out_refund: "Credit note", in_bill: "Bill", in_refund: "Debit note" }[inv.kind];
  return (
    <main style={{ maxWidth: 900 }}>
      <PageHeader printable back={{ href: `/billing?type=${out ? "customer" : "supplier"}`, label: out ? "Customer invoices" : "Supplier bills" }} title={inv.number ?? `Draft ${title.toLowerCase()}`}
        sub={<>{inv.party_name} · {inv.invoice_date}, due {inv.due_date} · total {inv.currency ? `${inv.currency} ` : ""}{inv.total} (VAT {inv.tax_total}){inv.currency && ` at ${Number(inv.fx_rate)}`}{inv.status === "posted" && <> · owed {inv.residual}</>}</>}
        status={<StatusBar steps={[{ key: "draft", label: "Draft" }, { key: "posted", label: "Posted" }, { key: "paid", label: "Paid" }]} current={inv.status === "posted" && Number(inv.residual) <= 0 ? "paid" : inv.status} cancelled={inv.status === "cancelled"} />} />

      {draft ? (
        <div className="card"><InvoiceForm invoice={inv} kind={inv.kind} parties={parties} products={products} outlets={outlets} dimensions={dimensions} taxes={taxes} terms={terms} currencies={currencies} /></div>
      ) : (
        <div className="scroll">
          <table className="data">
            <thead><tr><th>Description</th><th style={{ textAlign: "right" }}>Qty</th><th style={{ textAlign: "right" }}>Price</th><th style={{ textAlign: "right" }}>Disc.</th><th style={{ textAlign: "right" }}>VAT</th><th style={{ textAlign: "right" }}>Amount</th></tr></thead>
            <tbody>{inv.lines.map((l) => (
              <tr key={l.id}><td>{l.description}</td><td className="num" style={{ textAlign: "right" }}>{Number(l.qty)}</td><td className="num" style={{ textAlign: "right" }}>{l.unit_price}</td><td className="num" style={{ textAlign: "right" }}>{Number(l.discount_pct)}%</td><td className="num" style={{ textAlign: "right" }}>{Number(l.tax_rate)}%</td><td className="num" style={{ textAlign: "right" }}>{l.line_subtotal}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}

      <div className="toolbar">
        {draft && canPost && <Form action={postInvoiceAction} submit="Post" className=""><input type="hidden" name="id" value={inv.id} /></Form>}
        {draft && <Form action={deleteInvoiceAction} submit="Delete draft" className=""><input type="hidden" name="id" value={inv.id} /></Form>}
        {inv.status === "posted" && canCancel && <Form action={cancelInvoiceAction} submit="Cancel (reverse in the books)" className=""><input type="hidden" name="id" value={inv.id} /></Form>}
        {inv.move_id && <Link href={`/accounting/entries/${inv.move_id}`}>See the accounting entry</Link>}
      </div>

      {open && canPay && (
        <>
          <h2>{out ? "Record a payment received" : "Record a payment made"}</h2>
          <div className="card">
            <Form action={registerPaymentAction} submit="Record payment">
              <input type="hidden" name="kind" value={out ? "in" : "out"} />
              <input type="hidden" name="partyId" value={inv.party_id} />
              <input type="hidden" name="invoiceId" value={inv.id} />
              <input type="hidden" name="outletId" value={inv.outlet_id} />
              <label>Amount<input name="amount" defaultValue={inv.residual} inputMode="decimal" required /></label>
              <label>Date<input name="date" type="date" defaultValue={today} required /></label>
              <label>Paid through<select name="journalId">{journals.filter((j) => j.kind === "bank" || j.kind === "cash").map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
              <label>Reference<input name="ref" /></label>
            </Form>
          </div>
        </>
      )}

      {inv.allocations.length > 0 && (
        <>
          <h2>Payments applied</h2>
          <div className="scroll"><table className="data"><tbody>
            {inv.allocations.map((a) => (
              <tr key={a.id}><td>{a.from_number}</td><td>{a.allocated_on}</td><td className="num" style={{ textAlign: "right" }}>{a.amount}</td>
                <td>{canUnapply && a.payment_id && <Form action={unapplyAction} submit="Un-apply" className=""><input type="hidden" name="id" value={a.id} /></Form>}</td></tr>
            ))}
          </tbody></table></div>
        </>
      )}
          <RecordExtras session={s} entity="billing.invoice" recordId={id} />
    </main>
  );
}
