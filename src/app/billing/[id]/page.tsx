import Link from "next/link";
import { getCashRounding } from "@modules/billing/service";
import { RecordExtras } from "../../ui/record-extras";
import { PageHeader, StatusBar } from "../../ui/page-header";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listAccounts, listDimensions, listJournals } from "@modules/accounting/service";
import { activeCurrencies } from "@modules/accounting/currency";
import { draftPaymentsFor, vatByRate, dueSchedule, earlyDiscountOffer, getInvoice, invoiceRelated, listInvoices, listSalespeople, listTaxes, listTerms, listWithholding } from "@modules/billing/service";
import { getMove } from "@modules/accounting/service";
import { listProducts } from "@modules/catalog/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { payLinkAction } from "../payment-services/actions";
import { listTransactions } from "@modules/payments_online/service";
import { cancelInvoiceAction, creditNoteAction, useCreditAction, refundCreditAction, deleteInvoiceAction, postInvoiceAction, registerPaymentAction, sendInvoiceAction, takeDiscountAction, unapplyAction } from "../actions";
import { InvoiceForm } from "../invoice-form";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";
import { StatButtons } from "@/app/ui/kit/stat-buttons";

export const dynamic = "force-dynamic";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const roundingStep = await getCashRounding(s).catch(() => null);
  const inv = await getInvoice(s, id).catch(() => notFound());
  const draft = inv.status === "draft";
  const withholding = inv.status === "posted" ? await listWithholding(s, { kind: inv.kind === "out_invoice" ? "in" : "out" }).catch(() => []) : [];
  const [schedule, offer] = inv.status === "posted" ? await Promise.all([dueSchedule(s, id).catch(() => []), earlyDiscountOffer(s, id).catch(() => null)]) : [[], null];
  const out = inv.kind === "out_invoice" || inv.kind === "out_refund";
  const [canPost, canCancel, canPay, canUnapply] = await Promise.all([userCan(s, "billing.invoice", "post"), userCan(s, "billing.invoice", "cancel"), userCan(s, "billing.payment", "pay"), userCan(s, "billing.payment", "unapply")]);
  const [{ rows: parties }, { rows: products }, outlets, dimensions, journals] = draft
    ? await Promise.all([listParties(s, { role: out ? "customer" : "supplier", pageSize: 300 }), listProducts(s, { pageSize: 500 }), outletChoices(s, catalogue, "billing.invoice", "create"), listDimensions(s).catch(() => []), Promise.resolve([])])
    : [{ rows: [] }, { rows: [] }, [], [], await listJournals(s).catch(() => [])];
  // A posted document lists its tags and splits under its lines.
  const vatRates = await vatByRate(s, id);
  const waiting = inv.status === "posted" && (inv.kind === "out_invoice" || inv.kind === "in_bill") && Number(inv.residual) > 0 ? await draftPaymentsFor(s, id).catch(() => []) : [];
  const writeOffAccounts = inv.status === "posted" && canPay ? (await listAccounts(s).catch(() => [])).filter((a) => !["receivable", "payable", "bank", "cash"].includes(a.subtype ?? "")) : [];
  const tagged = Object.keys(inv.tags ?? {}).length + Object.keys(inv.split ?? {}).length > 0;
  const dims = draft ? dimensions : tagged ? await listDimensions(s).catch(() => []) : [];
  const tagChips = dims.flatMap((d) => {
    const parts = inv.split?.[d.id];
    const name = (v: string) => d.values.find((x) => x.id === v)?.name ?? "?";
    if (parts?.length) return parts.map((x) => ({ key: `${d.id}-${x.valueId}`, text: `${d.name}: ${name(x.valueId)} ${Number(x.share)}%` }));
    const one = inv.tags?.[d.id];
    return one ? [{ key: d.id, text: `${d.name}: ${name(one)}` }] : [];
  });
  const [taxes, terms, currencies, people] = draft ? await Promise.all([listTaxes(s, { forKind: out ? "sales" : "purchase" }).catch(() => []), listTerms(s).catch(() => []), activeCurrencies(s).catch(() => []), listSalespeople(s).catch(() => [])]) : [[], [], [], []];
  const canLink = inv.kind === "out_invoice" && inv.status === "posted" && Number(inv.residual) > 0 && (await userCan(s, "payments_online.transaction", "read")) && (await userCan(s, "billing.invoice", "write"));
  const attempts = canLink ? await listTransactions(s, { invoiceId: id, limit: 10 }).catch(() => []) : [];
  const open = inv.status === "posted" && Number(inv.residual) > 0 && (inv.kind === "out_invoice" || inv.kind === "in_bill");
  // A credit note larger than what its invoice still owed keeps the rest as credit: use it on another invoice or pay it back.
  const credit = inv.status === "posted" && Number(inv.residual) > 0 && (inv.kind === "out_refund" || inv.kind === "in_refund") && canPay;
  const creditTargets = credit
    ? (await listInvoices(s, { partyId: inv.party_id, kinds: [inv.kind === "out_refund" ? "out_invoice" : "in_bill"], unpaidOnly: true, pageSize: 50 }).catch(() => ({ rows: [] }))).rows
        .filter((r) => (r.currency ?? null) === (inv.currency ?? null))
    : [];
  const today = new Date().toISOString().slice(0, 10);
  const posted = inv.status === "posted";
  const [related, move, canWrite, canCreate] = await Promise.all([
    invoiceRelated(s, id).catch(() => ({ corrections: [], sends: [], party_email: null })),
    inv.move_id ? getMove(s, inv.move_id).catch(() => null) : Promise.resolve(null),
    userCan(s, "billing.invoice", "write"),
    userCan(s, "billing.invoice", "create"),
  ]);
  const canSend = posted && out && canWrite;
  const canCredit = posted && (inv.kind === "out_invoice" || inv.kind === "in_bill") && canCreate; // a paid invoice can be credited too: the money paid becomes credit
  const draftTitle = { out_invoice: t("Draft invoice"), out_refund: t("Draft credit note"), in_bill: t("Draft bill"), in_refund: t("Draft debit note") }[inv.kind];
  return (
    <main>
      <PageHeader printable back={{ href: `/billing?type=${out ? "customer" : "supplier"}`, label: out ? t("Customer invoices") : t("Supplier bills") }} title={inv.number ?? draftTitle}
        sub={<>{inv.party_name} · {inv.invoice_date}, {t("due {date}", { date: inv.due_date })}{inv.accounting_date && <> · {t("in the books on {date}", { date: inv.accounting_date })}</>}{inv.salesperson_name && <> · {t("sold by {name}", { name: inv.salesperson_name })}</>} · {t("total {amount}", { amount: `${inv.currency ? `${inv.currency} ` : ""}${inv.total}` })} ({t("VAT {amount}", { amount: inv.tax_total })}){inv.currency && ` ${t("at {rate}", { rate: Number(inv.fx_rate) })}`}{inv.status === "posted" && <> · {inv.kind === "out_refund" || inv.kind === "in_refund" ? t("credit left {amount}", { amount: inv.residual }) : t("owed {amount}", { amount: inv.residual })}</>}</>}
        status={<StatusBar steps={[{ key: "draft", label: t("Draft") }, { key: "posted", label: t("Posted") }, { key: "paid", label: t("Paid") }]} current={inv.status === "posted" && Number(inv.residual) <= 0 ? "paid" : inv.status} cancelled={inv.status === "cancelled"} />} />

      <StatButtons stats={[
        ...(inv.allocations.some((a) => a.payment_id) ? [{ label: t("Payments"), count: inv.allocations.filter((a) => a.payment_id).length, href: "#applied" }] : []),
        ...(related.corrections.length ? [{ label: out ? t("Credit notes") : t("Debit notes"), count: related.corrections.length, href: related.corrections.length === 1 ? `/billing/${related.corrections[0]!.id}` : `/billing?type=${out ? "customer" : "supplier"}&f=kind:${out ? "out_refund" : "in_refund"}&s=${encodeURIComponent(`partner:${inv.party_name}`)}` }] : []),
        ...(inv.original_invoice_id ? [{ label: t("Corrects invoice"), count: 1, href: `/billing/${inv.original_invoice_id}` }] : []),
        ...(move ? [{ label: t("Journal entry"), count: 1, href: `/accounting/entries/${move.id}` }] : []),
      ]} />

      {draft ? (
        <div className="card"><InvoiceForm invoice={inv} kind={inv.kind} parties={parties} products={products} outlets={outlets} dimensions={dimensions} taxes={taxes} terms={terms} currencies={currencies} people={people} me={s.userId} rounding={!!roundingStep} /></div>
      ) : (
        <div className="scroll">
          <table className="data">
            <thead><tr><th>{t("Description")}</th><th style={{ textAlign: "right" }}>{t("Qty")}</th><th style={{ textAlign: "right" }}>{t("Price")}</th><th style={{ textAlign: "right" }}>{t("Disc.")}</th><th style={{ textAlign: "right" }}>{t("VAT")}</th><th style={{ textAlign: "right" }}>{t("Amount")}</th></tr></thead>
            <tbody>{inv.lines.map((l) => (
              <tr key={l.id}><td>{l.description}</td><td className="num" style={{ textAlign: "right" }}>{Number(l.qty)}</td><td className="num" style={{ textAlign: "right" }}>{l.unit_price}</td><td className="num" style={{ textAlign: "right" }}>{Number(l.discount_pct)}%</td><td className="num" style={{ textAlign: "right" }}>{Number(l.tax_rate)}%</td><td className="num" style={{ textAlign: "right" }}>{l.line_subtotal}</td></tr>
            ))}</tbody>
            <tfoot>
              <tr><td colSpan={5}>{t("Untaxed amount")}</td><td className="num" style={{ textAlign: "right" }}>{inv.subtotal}</td></tr>
              {vatRates.length > 1
                ? vatRates.map((r) => <tr key={r.rate}><td colSpan={5}>{t("VAT {rate}% on {base}", { rate: Number(r.rate), base: r.base })}</td><td className="num" style={{ textAlign: "right" }}>{r.tax}</td></tr>)
                : <tr><td colSpan={5}>{t("VAT")}</td><td className="num" style={{ textAlign: "right" }}>{inv.tax_total}</td></tr>}
              {Number(inv.rounding) !== 0 && <tr><td colSpan={5}>{t("Cash rounding")}</td><td className="num" style={{ textAlign: "right" }}>{inv.rounding}</td></tr>}
              <tr><th colSpan={5}>{t("Total")}</th><th className="num" style={{ textAlign: "right" }}>{inv.total}</th></tr>
            </tfoot>
          </table>
        </div>
      )}
      {!draft && (inv.delivery_address || inv.incoterm) && (
        <p className="muted">
          {inv.delivery_address && t("Deliver to: {address}", { address: inv.delivery_address })}
          {inv.delivery_address && inv.incoterm && " · "}
          {inv.incoterm && t("Incoterm: {code} {place}", { code: inv.incoterm, place: inv.incoterm_place ?? "" }).trim()}
        </p>
      )}
      {!draft && tagChips.length > 0 && <div className="chips" style={{ marginTop: 8 }}>{tagChips.map((c) => <span className="chip" key={c.key}>{c.text}</span>)}</div>}

      <div className="toolbar">
        {draft && canPost && <Form action={postInvoiceAction} submit={t("Post")} className=""><input type="hidden" name="id" value={inv.id} /></Form>}
        {draft && <RowMenu><Form action={deleteInvoiceAction} submit={t("Delete draft")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={inv.id} /></Form></RowMenu>}
        {canSend && (
          <AddDialog where="inline" trigger={related.sends.length ? t("Send again") : t("Send")} title={t("Send by email")}>
            <Form action={sendInvoiceAction} submit={t("Send")}>
              <div className="stack">
              <input type="hidden" name="id" value={inv.id} />
              <label>{t("To")}<input name="to" type="email" defaultValue={related.party_email ?? ""} placeholder={t("Customer's email")} required /></label>
              <label>{t("Message (optional)")}<textarea name="message" rows={4} /></label>
              <p className="muted">{t("The email lists the lines, the total and what is still owed. Customers with a portal sign-in also get a link to it.")}</p>
              </div>
            </Form>
          </AddDialog>
        )}
        {canCredit && (
          <AddDialog where="inline" tone="ghost" trigger={out ? t("Credit note") : t("Debit note")} title={out ? t("Credit note") : t("Debit note")}>
            <Form action={creditNoteAction} submit={t("Make the draft")}>
              <div className="stack">
              <input type="hidden" name="id" value={inv.id} />
              <label>{t("Reason")}<input name="reason" maxLength={300} placeholder={t("e.g. Goods returned")} /></label>
              <label>{t("Date")}<input name="date" type="date" defaultValue={today} min={inv.invoice_date} required /></label>
              <p className="muted">{t("A draft with the same lines opens. Change the quantities or prices to credit part of it, then post it: it reduces what is owed on this invoice.")}</p>
              </div>
            </Form>
          </AddDialog>
        )}
        {inv.status === "posted" && canCancel && <Form action={cancelInvoiceAction} submit={t("Cancel (reverse in the books)")} className="" tone="ghost"><input type="hidden" name="id" value={inv.id} /></Form>}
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

      {waiting.length > 0 && (
        <p className="badge warn" role="status">
          {waiting.some((w) => w.named)
            ? t("A draft payment of {amount} dated {date} will pay this when it is posted.", { amount: waiting.find((w) => w.named)!.amount, date: waiting.find((w) => w.named)!.payment_date })
            : t("{n} draft payments for this partner may pay this when posted.", { n: waiting.length })}{" "}
          <Link href={`/billing/payments?kind=${out ? "in" : "out"}`}>{t("Draft payments")}</Link>
        </p>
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
              {(inv.kind === "out_invoice" || inv.kind === "in_bill") && (
                <fieldset className="card" style={{ padding: 12 }}>
                  <legend>{t("If the amount is less than what is owed")}</legend>
                  <label><input type="radio" name="difference" value="open" defaultChecked /> {t("Keep the rest open")}</label>
                  <label><input type="radio" name="difference" value="writeoff" /> {t("Mark as fully paid and write off the rest")}</label>
                  <label>{t("Write-off account")}<select name="writeOffAccountId"><option value="">—</option>{writeOffAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
                  <label>{t("Label")}<input name="writeOffLabel" placeholder={t("Payment difference")} maxLength={120} /></label>
                </fieldset>
              )}
            </Form>
          </div>
        </>
      )}

      {credit && (
        <div className="card" style={{ marginBottom: 12 }}>
          <h3>{out ? t("Credit left for the customer: {amount}", { amount: inv.residual }) : t("Credit left from the supplier: {amount}", { amount: inv.residual })}</h3>
          <p className="muted">{t("This credit note is larger than what was still owed. Use the rest on another invoice, or pay it back.")}</p>
          <div className="grid">
            <div>
              <h4>{out ? t("Use on an invoice") : t("Use on a bill")}</h4>
              {creditTargets.length === 0 ? (
                <p className="muted">{out ? t("This customer has no open invoices in this currency.") : t("This supplier has no open bills in this currency.")}</p>
              ) : (
                <Form action={useCreditAction} submit={t("Use credit")}>
                  <input type="hidden" name="id" value={inv.id} />
                  <div className="stack">
                    <label>{out ? t("Invoice") : t("Bill")}<select name="invoiceId">{creditTargets.map((r) => <option key={r.id} value={r.id}>{r.number} · {r.invoice_date} · {t("owed {amount}", { amount: r.residual })}</option>)}</select></label>
                    <label>{t("Amount (empty uses as much as fits)")}<input name="amount" inputMode="decimal" /></label>
                  </div>
                </Form>
              )}
            </div>
            <div>
              <h4>{out ? t("Refund the customer") : t("Receive the refund")}</h4>
              <Form action={refundCreditAction} submit={out ? t("Record refund") : t("Record refund received")} tone="ghost">
                <input type="hidden" name="id" value={inv.id} />
                <div className="stack">
                  <label>{t("Amount")}<input name="amount" defaultValue={inv.residual} inputMode="decimal" required /></label>
                  <label>{t("Date")}<input name="date" type="date" defaultValue={today} required /></label>
                  <label>{out ? t("Paid from") : t("Received in")}<select name="journalId">{journals.filter((j) => j.kind === "bank" || j.kind === "cash").map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
                  <label>{t("Reference")}<input name="ref" /></label>
                </div>
              </Form>
            </div>
          </div>
        </div>
      )}

      {move && (
        <details className="card" style={{ marginBottom: 12 }}>
          <summary><b>{t("Journal items")}</b> <span className="muted">{move.number ?? ""}</span></summary>
          <div className="scroll">
            <table className="data">
              <thead><tr><th>{t("Account")}</th><th>{t("Label")}</th><th style={{ textAlign: "right" }}>{t("Debit")}</th><th style={{ textAlign: "right" }}>{t("Credit")}</th></tr></thead>
              <tbody>{move.lines.map((l) => (
                <tr key={l.id}><td>{l.account_code} {l.account_name}</td><td>{l.description ?? ""}</td><td className="num" style={{ textAlign: "right" }}>{Number(l.debit) ? l.debit : ""}</td><td className="num" style={{ textAlign: "right" }}>{Number(l.credit) ? l.credit : ""}</td></tr>
              ))}</tbody>
              <tfoot><tr><td colSpan={2} /><td className="num" style={{ textAlign: "right" }}>{move.total_debit}</td><td className="num" style={{ textAlign: "right" }}>{move.total_credit}</td></tr></tfoot>
            </table>
          </div>
        </details>
      )}

      {related.sends.length > 0 && (
        <p className="muted">{t("Sent to {email} on {date}.", { email: related.sends[0]!.to_email, date: related.sends[0]!.sent_at.slice(0, 16).replace("T", " ") })}{related.sends.length > 1 ? ` ${t("{count} emails in all.", { count: related.sends.length })}` : ""}</p>
      )}

      {inv.allocations.length > 0 && (
        <>
          <h2 id="applied">{inv.kind === "out_refund" || inv.kind === "in_refund" ? t("Where the credit went") : t("Payments applied")}</h2>
          <div className="scroll"><table className="data"><tbody>
            {inv.allocations.map((a) => (
              <tr key={a.id}><td><Link href={a.other_kind === "payment" ? `/billing/payments/${a.other_id}` : a.other_kind === "writeoff" ? `/accounting/entries/${a.other_id}` : `/billing/${a.other_id}`}>{a.from_number}</Link></td><td>{a.allocated_on}</td><td className="num" style={{ textAlign: "right" }}>{a.amount}</td>
                <td>{canUnapply && !a.correction && !((inv.kind === "out_refund" || inv.kind === "in_refund") && a.payment_id) && <Form action={unapplyAction} submit={t("Un-apply")} className=""><input type="hidden" name="id" value={a.id} /></Form>}</td></tr>
            ))}
          </tbody></table></div>
        </>
      )}
          <RecordExtras session={s} entity="billing.invoice" recordId={id} />
    </main>
  );
}
