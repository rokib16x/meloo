import Link from "next/link";
import { RecordExtras } from "../../ui/record-extras";
import { PageHeader, StatusBar } from "../../ui/page-header";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listDimensions, listJournals } from "@modules/accounting/service";
import { activeCurrencies } from "@modules/accounting/currency";
import { dueSchedule, earlyDiscountOffer, getInvoice, listTaxes, listTerms, listWithholding } from "@modules/billing/service";
import { listProducts } from "@modules/catalog/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { payLinkAction } from "../payment-services/actions";
import { listTransactions } from "@modules/payments_online/service";
import { cancelInvoiceAction, deleteInvoiceAction, postInvoiceAction, registerPaymentAction, takeDiscountAction, unapplyAction } from "../actions";
import { InvoiceForm } from "../invoice-form";

export const dynamic = "force-dynamic";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const inv = await getInvoice(s, id).catch(() => notFound());
  const draft = inv.status === "draft";
  const withholding = inv.status === "posted" ? await listWithholding(s, { kind: inv.kind === "out_invoice" ? "in" : "out" }).catch(() => []) : [];
  const [schedule, offer] = inv.status === "posted" ? await Promise.all([dueSchedule(s, id).catch(() => []), earlyDiscountOffer(s, id).catch(() => null)]) : [[], null];
  const out = inv.kind === "out_invoice" || inv.kind === "out_refund";
  const [canPost, canCancel, canPay, canUnapply] = await Promise.all([userCan(s, "billing.invoice", "post"), userCan(s, "billing.invoice", "cancel"), userCan(s, "billing.payment", "pay"), userCan(s, "billing.payment", "unapply")]);
  const [{ rows: parties }, { rows: products }, outlets, dimensions, journals] = draft
    ? await Promise.all([listParties(s, { role: out ? "customer" : "supplier", pageSize: 300 }), listProducts(s, { pageSize: 500 }), outletChoices(s, catalogue, "billing.invoice", "create"), listDimensions(s).catch(() => []), Promise.resolve([])])
    : [{ rows: [] }, { rows: [] }, [], [], await listJournals(s).catch(() => [])];
  const [taxes, terms, currencies] = draft ? await Promise.all([listTaxes(s, { forKind: out ? "sales" : "purchase" }).catch(() => []), listTerms(s).catch(() => []), activeCurrencies(s).catch(() => [])]) : [[], [], []];
  const canLink = inv.kind === "out_invoice" && inv.status === "posted" && Number(inv.residual) > 0 && (await userCan(s, "payments_online.transaction", "read")) && (await userCan(s, "billing.invoice", "write"));
  const attempts = canLink ? await listTransactions(s, { invoiceId: id, limit: 10 }).catch(() => []) : [];
  const open = inv.status === "posted" && Number(inv.residual) > 0 && (inv.kind === "out_invoice" || inv.kind === "in_bill");
  const today = new Date().toISOString().slice(0, 10);
  const draftTitle = { out_invoice: t("Draft invoice"), out_refund: t("Draft credit note"), in_bill: t("Draft bill"), in_refund: t("Draft debit note") }[inv.kind];
  return (
    <main style={{ maxWidth: 900 }}>
      <PageHeader printable back={{ href: `/billing?type=${out ? "customer" : "supplier"}`, label: out ? t("Customer invoices") : t("Supplier bills") }} title={inv.number ?? draftTitle}
        sub={<>{inv.party_name} · {inv.invoice_date}, {t("due {date}", { date: inv.due_date })} · {t("total {amount}", { amount: `${inv.currency ? `${inv.currency} ` : ""}${inv.total}` })} ({t("VAT {amount}", { amount: inv.tax_total })}){inv.currency && ` ${t("at {rate}", { rate: Number(inv.fx_rate) })}`}{inv.status === "posted" && <> · {t("owed {amount}", { amount: inv.residual })}</>}</>}
        status={<StatusBar steps={[{ key: "draft", label: t("Draft") }, { key: "posted", label: t("Posted") }, { key: "paid", label: t("Paid") }]} current={inv.status === "posted" && Number(inv.residual) <= 0 ? "paid" : inv.status} cancelled={inv.status === "cancelled"} />} />

      {draft ? (
        <div className="card"><InvoiceForm invoice={inv} kind={inv.kind} parties={parties} products={products} outlets={outlets} dimensions={dimensions} taxes={taxes} terms={terms} currencies={currencies} /></div>
      ) : (
        <div className="scroll">
          <table className="data">
            <thead><tr><th>{t("Description")}</th><th style={{ textAlign: "right" }}>{t("Qty")}</th><th style={{ textAlign: "right" }}>{t("Price")}</th><th style={{ textAlign: "right" }}>{t("Disc.")}</th><th style={{ textAlign: "right" }}>{t("VAT")}</th><th style={{ textAlign: "right" }}>{t("Amount")}</th></tr></thead>
            <tbody>{inv.lines.map((l) => (
              <tr key={l.id}><td>{l.description}</td><td className="num" style={{ textAlign: "right" }}>{Number(l.qty)}</td><td className="num" style={{ textAlign: "right" }}>{l.unit_price}</td><td className="num" style={{ textAlign: "right" }}>{Number(l.discount_pct)}%</td><td className="num" style={{ textAlign: "right" }}>{Number(l.tax_rate)}%</td><td className="num" style={{ textAlign: "right" }}>{l.line_subtotal}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}

      <div className="toolbar">
        {draft && canPost && <Form action={postInvoiceAction} submit={t("Post")} className=""><input type="hidden" name="id" value={inv.id} /></Form>}
        {draft && <Form action={deleteInvoiceAction} submit={t("Delete draft")} className=""><input type="hidden" name="id" value={inv.id} /></Form>}
        {inv.status === "posted" && canCancel && <Form action={cancelInvoiceAction} submit={t("Cancel (reverse in the books)")} className=""><input type="hidden" name="id" value={inv.id} /></Form>}
        {inv.move_id && <Link href={`/accounting/entries/${inv.move_id}`}>{t("See the accounting entry")}</Link>}
        {inv.kind === "out_invoice" && inv.status === "posted" && <Link href={`/billing/${inv.id}/mushak`}>{t("VAT challan (Mushak 6.3)")}</Link>}
      </div>

      {inv.status === "posted" && (schedule.length > 1 || offer?.available || offer?.taken || (offer && Number(offer.pct) > 0)) && (
        <div className="card" style={{ marginBottom: 12 }}>
          {schedule.length > 1 && (
            <>
              <h3>{t("Due dates")}</h3>
              <table className="data"><thead><tr><th>{t("Due")}</th><th style={{ textAlign: "right" }}>{t("Amount")}</th><th style={{ textAlign: "right" }}>{t("Still owed")}</th></tr></thead>
                <tbody>{schedule.map((r) => <tr key={r.seq}><td>{r.due_date}</td><td className="num" style={{ textAlign: "right" }}>{r.amount}</td><td className="num" style={{ textAlign: "right" }}>{r.residual}</td></tr>)}</tbody></table>
            </>
          )}
          {offer && Number(offer.pct) > 0 && (
            <p className="muted">
              {offer.available ? t("{pct}% off ({amount}) if settled by {date}.", { pct: Number(offer.pct), amount: offer.amount, date: offer.until ?? "" }) : offer.taken ? t("The early-payment discount was taken.") : offer.reason ? t(offer.reason) : ""}
            </p>
          )}
          {offer?.available && canPost && <Form action={takeDiscountAction} submit={t("Apply the early-payment discount")} className=""><input type="hidden" name="id" value={inv.id} /></Form>}
        </div>
      )}

      {canLink && (
        <div className="card" style={{ marginBottom: 12 }}>
          <h3>{t("Online payment")}</h3>
          <Form action={payLinkAction} submit={t("Make a payment link")} className=""><input type="hidden" name="invoiceId" value={inv.id} /></Form>
          <p className="muted">{t("Send the link to the customer. A new link replaces the old one.")}</p>
          {attempts.length > 0 && <table className="data"><tbody>{attempts.map((a) => <tr key={a.id}><td>{a.created_at.slice(0, 16)}</td><td>{a.provider}</td><td className="num" style={{ textAlign: "right" }}>{a.amount}</td><td>{a.state}</td></tr>)}</tbody></table>}
        </div>
      )}

      {open && canPay && (
        <>
          <h2>{out ? t("Record a payment received") : t("Record a payment made")}</h2>
          <div className="card">
            <Form action={registerPaymentAction} submit={t("Record payment")}>
              <input type="hidden" name="kind" value={out ? "in" : "out"} />
              <input type="hidden" name="partyId" value={inv.party_id} />
              <input type="hidden" name="invoiceId" value={inv.id} />
              <input type="hidden" name="outletId" value={inv.outlet_id} />
              <label>{t("Amount")}<input name="amount" defaultValue={inv.residual} inputMode="decimal" required /></label>
              <label>{t("Date")}<input name="date" type="date" defaultValue={today} required /></label>
              <label>{t("Paid through")}<select name="journalId">{journals.filter((j) => j.kind === "bank" || j.kind === "cash").map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
              {withholding.length > 0 && <label>{t("Tax held back (optional)")}<select name="withholdingCategoryId"><option value="">—</option>{withholding.map((w) => <option key={w.id} value={w.id}>{w.name} ({Number(w.rate)}%)</option>)}</select></label>}
              <label>{t("Reference")}<input name="ref" /></label>
            </Form>
          </div>
        </>
      )}

      {inv.allocations.length > 0 && (
        <>
          <h2>{t("Payments applied")}</h2>
          <div className="scroll"><table className="data"><tbody>
            {inv.allocations.map((a) => (
              <tr key={a.id}><td>{a.from_number}</td><td>{a.allocated_on}</td><td className="num" style={{ textAlign: "right" }}>{a.amount}</td>
                <td>{canUnapply && a.payment_id && <Form action={unapplyAction} submit={t("Un-apply")} className=""><input type="hidden" name="id" value={a.id} /></Form>}</td></tr>
            ))}
          </tbody></table></div>
        </>
      )}
          <RecordExtras session={s} entity="billing.invoice" recordId={id} />
    </main>
  );
}
