import Link from "next/link";
import { notFound } from "next/navigation";
import { getPayment, paymentSide } from "@modules/billing/service";
import { getMove } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { PageHeader, StatusBar } from "../../../ui/page-header";
import { RecordExtras } from "../../../ui/record-extras";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { StatButtons } from "@/app/ui/kit/stat-buttons";
import { cancelPaymentAction, markPaymentSentAction, unapplyAction } from "../../actions";
import { groupDigits } from "../../../ui/format";

export const dynamic = "force-dynamic";

export default async function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const p = await getPayment(s, id).catch(() => notFound());
  const [move, canCancel, canUnapply, canPay] = await Promise.all([
    getMove(s, p.move_id).catch(() => null),
    userCan(s, "billing.payment", "cancel"),
    userCan(s, "billing.payment", "unapply"),
    userCan(s, "billing.payment", "pay"),
  ]);
  const METHOD: Record<string, string> = { transfer: t("Bank transfer"), cheque: t("Cheque"), cash: t("Cash"), card: t("Card"), online: t("Online") };
  const cur = p.currency ? `${p.currency} ` : "";
  const right = { textAlign: "right" } as const;
  const posted = p.status === "posted";
  const invoices = p.applied.filter((a) => a.kind === "out_invoice" || a.kind === "in_bill").length;
  const notes = p.applied.length - invoices;
  // A refund to a customer goes out but belongs with customer payments.
  const customer = paymentSide(p) === "customer";
  const refund = customer !== (p.kind === "in");
  return (
    <main>
      <PageHeader
        printable
        back={{ href: `/billing/payments?kind=${customer ? "in" : "out"}`, label: customer ? t("Customer payments") : t("Vendor payments") }}
        title={p.number}
        sub={<>{p.kind === "in" ? t("Received from {name}", { name: p.party_name }) : t("Paid to {name}", { name: p.party_name })} · {p.payment_date} · {cur}{groupDigits(p.amount)}</>}
        status={<StatusBar
          steps={[{ key: "posted", label: t("Posted") }, ...(p.kind === "out" ? [{ key: "sent", label: t("Sent") }] : []), { key: "reconciled", label: t("Reconciled") }]}
          current={p.reconciled ? "reconciled" : p.sent_on ? "sent" : "posted"} cancelled={!posted} />}
      />
      <StatButtons stats={[
        ...(invoices ? [{ label: p.kind === "in" ? t("Invoices") : t("Bills"), count: invoices, href: "#applied" }] : []),
        ...(notes ? [{ label: customer ? t("Credit notes") : t("Debit notes"), count: notes, href: "#applied" }] : []),
        ...(move ? [{ label: t("Journal entry"), count: 1, href: `/accounting/entries/${move.id}` }] : []),
      ]} />

      <div className="card">
        <dl className="facts">
          <div><dt>{customer ? t("Customer") : t("Vendor")}</dt><dd>{p.party_name}</dd></div>
          <div><dt>{t("Amount")}</dt><dd className="num">{cur}{groupDigits(p.amount)}</dd></div>
          <div><dt>{t("Date")}</dt><dd>{p.payment_date}</dd></div>
          <div><dt>{t("Journal")}</dt><dd>{p.journal_name}</dd></div>
          {p.method && <div><dt>{t("Method")}</dt><dd>{METHOD[p.method]}{p.cheque_number ? ` ${t("no. {number}", { number: p.cheque_number })}` : ""}</dd></div>}
          {p.sent_on && <div><dt>{t("Sent")}</dt><dd>{p.sent_on}</dd></div>}
          {p.ref && <div><dt>{t("Reference")}</dt><dd>{p.ref}</dd></div>}
          {p.memo && <div><dt>{t("Memo")}</dt><dd>{p.memo}</dd></div>}
          {Number(p.withholding_amount) > 0 && <div><dt>{t("Tax held back")}</dt><dd className="num">{cur}{p.withholding_amount}</dd></div>}
          {posted && <div><dt>{t("Not yet applied")}</dt><dd className="num">{cur}{p.unallocated}</dd></div>}
        </dl>
      </div>

      <div className="toolbar">
        {posted && p.kind === "out" && p.method === "cheque" && <Link className="btn ghost" href={`/billing/payments/${p.id}/cheque`}>{t("Print cheque")}</Link>}
        {posted && canPay && p.kind === "out" && (
          <Form action={markPaymentSentAction} submit={p.sent_on ? t("Take off the sent mark") : t("Mark as sent")} className="" tone={p.sent_on ? "ghost" : undefined}>
            <input type="hidden" name="id" value={p.id} /><input type="hidden" name="sent" value={p.sent_on ? "0" : "1"} />
          </Form>
        )}
        {posted && canCancel && <Form action={cancelPaymentAction} submit={t("Cancel (reverse in the books)")} className="" tone="ghost" confirm={t("Cancel this payment? Its entry is reversed and the invoices it paid are owed again.")}><input type="hidden" name="id" value={p.id} /></Form>}
      </div>

      <h2 id="applied">{t("Applied to")}</h2>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Document")}</th><th>{t("Date")}</th><th style={right}>{t("Amount")}</th><th /></tr></thead>
          <tbody>
            {p.applied.map((a) => (
              <tr key={a.id}>
                <td><Link href={`/billing/${a.invoice_id}`}>{a.number}</Link></td>
                <td>{a.allocated_on}</td>
                <td className="num" style={right}>{cur}{groupDigits(a.amount)}</td>
                <td>{canUnapply && posted && !refund && <Form action={unapplyAction} submit={t("Un-apply")} className="" tone="ghost"><input type="hidden" name="id" value={a.id} /></Form>}</td>
              </tr>
            ))}
            {p.applied.length === 0 && <tr><td colSpan={4} className="muted">{t("Not applied to any invoice yet.")}</td></tr>}
          </tbody>
        </table>
      </div>

      {move && (
        <details className="card" style={{ marginTop: 12 }}>
          <summary><b>{t("Journal items")}</b> <span className="muted">{move.number ?? ""}</span></summary>
          <div className="scroll">
            <table className="data">
              <thead><tr><th>{t("Account")}</th><th>{t("Label")}</th><th style={right}>{t("Debit")}</th><th style={right}>{t("Credit")}</th></tr></thead>
              <tbody>{move.lines.map((l) => (
                <tr key={l.id}><td>{l.account_code} {l.account_name}</td><td>{l.description ?? ""}</td><td className="num" style={right}>{Number(l.debit) ? l.debit : ""}</td><td className="num" style={right}>{Number(l.credit) ? l.credit : ""}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      )}
      <RecordExtras session={s} entity="billing.payment" recordId={id} />
    </main>
  );
}
