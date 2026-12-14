import Link from "next/link";
import { customerStatement } from "@modules/billing/statement";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { PrintButton } from "../../../ui/print-button";
import { orNotFound, userCan } from "../../../ui/can";
import { sendStatementAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function StatementPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const now = new Date();
  const from = sp.from || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
  const to = sp.to || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).toISOString().slice(0, 10);
  const st = await orNotFound(customerStatement(s, id, { from, to }));
  const canSend = await userCan(s, "billing.invoice", "write");
  const right = { textAlign: "right" } as const;
  return (
    <main>
      <nav className="crumbs no-print" aria-label={t("Breadcrumb")}><Link href="/billing/statements">← {t("Customer statements")}</Link></nav>
      <h1>{t("Statement for {name}", { name: st.party.name })}</h1>
      <form className="toolbar no-print" action={`/billing/statements/${id}`}>
        <label>{t("From")} <input type="date" name="from" defaultValue={from} /></label>
        <label>{t("To")} <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn ghost" type="submit">{t("Show")}</button>
        <PrintButton />
      </form>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Date")}</th><th>{t("Document")}</th><th>{t("Number")}</th><th style={right}>{t("Charged")}</th><th style={right}>{t("Paid or credited")}</th><th style={right}>{t("Balance")}</th></tr></thead>
        <tbody>
          <tr className="ghead"><td colSpan={5}>{t("Balance on {date}", { date: st.from })}</td><td className="num" style={right}>{st.opening}</td></tr>
          {st.rows.map((r, i) => <tr key={i}><td>{r.date}</td><td>{r.type === "Invoice" ? t("Invoice") : r.type === "Payment" ? t("Payment") : r.type === "Refund" ? t("Refund") : t("Credit note")}</td><td>{r.number}</td><td className="num" style={right}>{r.debit !== "0.00" ? r.debit : ""}</td><td className="num" style={right}>{r.credit !== "0.00" ? r.credit : ""}</td><td className="num" style={right}>{r.balance}</td></tr>)}
          <tr className="ghead"><td colSpan={5}>{t("Balance on {date}", { date: st.to })}</td><td className="num" style={right}>{st.closing}</td></tr>
        </tbody>
      </table></div>
      <p><strong>{t("Overdue today: {amount}", { amount: st.overdue })}</strong></p>
      {canSend && (
        <div className="card no-print" style={{ maxWidth: 520 }}>
          <Form action={sendStatementAction} submit={t("Email this statement")}>
            <input type="hidden" name="id" value={id} /><input type="hidden" name="from" value={from} /><input type="hidden" name="to" value={to} />
            <p className="muted">{st.party.email ? t("It goes to {email}.", { email: st.party.email }) : t("This customer has no email address yet.")}</p>
          </Form>
        </div>
      )}
    </main>
  );
}
