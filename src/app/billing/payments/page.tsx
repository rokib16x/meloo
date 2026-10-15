import Link from "next/link";
import { listPayments } from "@modules/billing/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { cancelPaymentAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function PaymentsPage() {
  const s = await requireSession();
  const t = await getT();
  const { rows } = await orNotFound(listPayments(s, { pageSize: 100 }));
  const [canPay, canCancel] = await Promise.all([userCan(s, "billing.payment", "pay"), userCan(s, "billing.payment", "cancel")]);
  return (
    <main>
      <h1>{t("Payments")}</h1>
      {canPay && <p><Link className="btn" href="/billing/payments/new">{t("Record a payment")}</Link> <Link href="/billing/payments/run?kind=out">{t("Pay several bills at once")}</Link> <Link href="/billing/payments/run?kind=in">{t("Collect several invoices at once")}</Link></p>}
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Number")}</th><th>{t("Date")}</th><th>{t("Who")}</th><th>{t("Through")}</th><th style={{ textAlign: "right" }}>{t("Amount")}</th><th style={{ textAlign: "right" }}>{t("Not yet applied")}</th><th /></tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>{p.number} <span className="chip">{p.kind === "in" ? t("received") : t("paid")}</span> {p.status === "cancelled" && <span className="badge bad">{t("cancelled")}</span>}</td>
                <td>{p.payment_date}</td><td>{p.party_name}</td><td>{p.journal_code}</td>
                <td className="num" style={{ textAlign: "right" }}>{p.amount}</td>
                <td className="num" style={{ textAlign: "right" }}>{p.status === "posted" ? p.unallocated : ""}</td>
                <td>{canCancel && p.status === "posted" && <Form action={cancelPaymentAction} submit={t("Cancel")} className=""><input type="hidden" name="id" value={p.id} /></Form>}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="muted">{t("No payments yet.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
