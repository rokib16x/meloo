import Link from "next/link";
import { notFound } from "next/navigation";
import { getLoan } from "@modules/accounting/loans";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { groupDigits as g } from "../../../ui/format";
import { userCan } from "../../../ui/can";
import { PageHeader, StatusBar } from "../../../ui/page-header";
import { RowMenu } from "@/app/ui/kit/dialogs";
import { confirmLoanAction, deleteLoanAction, payLoanAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function LoanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const loan = await getLoan(s, id).catch(() => notFound());
  const [canEdit, canPay] = await Promise.all([userCan(s, "accounting.loan", "write"), userCan(s, "accounting.loan", "pay")]);
  const today = new Date().toISOString().slice(0, 10);
  const due = loan.lines.filter((l) => !l.move_id && l.due_date <= today).length;
  const right = { textAlign: "right" } as const;
  return (
    <main>
      <PageHeader
        back={{ href: "/accounting/loans", label: t("Loans") }}
        title={loan.name}
        sub={<>{loan.party ? `${loan.party} · ` : ""}{g(loan.amount)} · {Number(loan.rate)}% · {t("{n} months", { n: loan.months })}</>}
        status={<StatusBar steps={[{ key: "draft", label: t("Draft") }, { key: "running", label: t("Running") }, { key: "closed", label: t("Paid off") }]} current={loan.state} cancelled={undefined} />}
      />
      <dl className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        <div><dt className="muted">{t("Money received on")}</dt><dd>{loan.received_on}{loan.receipt_move_id && <> · <Link href={`/accounting/entries/${loan.receipt_move_id}`}>{t("entry")}</Link></>}</dd></div>
        <div><dt className="muted">{t("Paid through")}</dt><dd>{loan.journal}</dd></div>
        <div><dt className="muted">{t("Loan account")}</dt><dd>{loan.loan_account}</dd></div>
        <div><dt className="muted">{t("Interest account")}</dt><dd>{loan.interest_account}</dd></div>
        <div><dt className="muted">{t("Still owed")}</dt><dd className="num">{g(loan.outstanding)}</dd></div>
        <div><dt className="muted">{t("Interest paid")}</dt><dd className="num">{g(loan.interest_paid)}</dd></div>
      </dl>

      <div className="toolbar">
        {loan.state === "draft" && canEdit && (
          <Form action={confirmLoanAction} submit={t("Confirm loan")} confirm={t("Confirm this loan? Its schedule can't be changed afterwards.")}>
            <input type="hidden" name="id" value={loan.id} />
            <label className="checks"><span><input type="checkbox" name="bookReceipt" defaultChecked /> {t("Book the money received on {date}", { date: loan.received_on })}</span></label>
          </Form>
        )}
        {loan.state === "draft" && canEdit && <RowMenu><Form action={deleteLoanAction} submit={t("Delete draft")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={loan.id} /></Form></RowMenu>}
        {loan.state === "running" && canPay && (
          <>
            <Form action={payLoanAction} submit={t("Pay next instalment")}><input type="hidden" name="id" value={loan.id} /></Form>
            {due > 1 && <Form action={payLoanAction} submit={t("Pay the {n} instalments due", { n: due })} tone="ghost"><input type="hidden" name="id" value={loan.id} /><input type="hidden" name="upTo" value={today} /></Form>}
          </>
        )}
      </div>

      <h2>{loan.state === "draft" ? t("Schedule (preview)") : t("Schedule")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>#</th><th>{t("Due")}</th><th style={right}>{t("Principal")}</th><th style={right}>{t("Interest")}</th><th style={right}>{t("Payment")}</th><th style={right}>{t("Still owed after")}</th><th>{t("Entry")}</th></tr></thead>
        <tbody>
          {loan.lines.map((l) => (
            <tr key={l.seq} className={l.move_id ? "muted" : undefined}>
              <td>{l.seq}</td><td>{l.due_date}{!l.move_id && loan.state === "running" && l.due_date < today && <> <span className="badge warn">{t("Due")}</span></>}</td>
              <td className="num" style={right}>{g(l.principal)}</td><td className="num" style={right}>{g(l.interest)}</td><td className="num" style={right}>{g(l.payment)}</td><td className="num" style={right}>{g(l.outstanding)}</td>
              <td>{l.move_id ? <Link href={`/accounting/entries/${l.move_id}`}>{l.move_number}</Link> : ""}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </main>
  );
}
