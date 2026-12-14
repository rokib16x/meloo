import Link from "next/link";
import { catalogue } from "@modules/index";
import { listLoans, loanTotals } from "@modules/accounting/loans";
import { listAccounts, listJournals } from "@modules/accounting/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { groupDigits as g } from "../../ui/format";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";
import { AddDialog } from "@/app/ui/kit/dialogs";
import { saveLoanAction } from "../actions";

export const dynamic = "force-dynamic";

/** Loans: what was borrowed, what is paid back, what is still owed and when the next instalment falls due. */
export default async function LoansPage() {
  const s = await requireSession();
  const t = await getT();
  const [loans, canEdit] = await orNotFound(Promise.all([listLoans(s), userCan(s, "accounting.loan", "create")]));
  const [accounts, journals, parties, outlets] = canEdit
    ? await Promise.all([listAccounts(s), listJournals(s), listParties(s, { pageSize: 500 }).then((r) => r.rows).catch(() => []), outletChoices(s, catalogue, "accounting.loan", "create")])
    : [[], [], [], []];
  const right = { textAlign: "right" } as const;
  const STATE = { draft: t("Draft"), running: t("Running"), closed: t("Paid off") } as const;
  const totals = await loanTotals(s);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Loans") }]} />
      <p className="lead">{t("Money borrowed and paid back in monthly instalments. Each instalment books the principal off the loan and the interest to its expense account.")}</p>
      {canEdit && (
        <AddDialog title={t("New loan")} trigger={t("New")} where="top">
          <Form action={saveLoanAction} submit={t("Save draft")}>
            <div className="stack">
              <label>{t("Name")}<input name="name" required maxLength={120} placeholder={t("e.g. Term loan from City Bank")} /></label>
              <label>{t("Lender (optional)")}<select name="partyId" defaultValue=""><option value="">—</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <label>{t("Amount borrowed")}<input name="amount" inputMode="decimal" required /></label>
              <label>{t("Yearly interest rate (%)")}<input name="rate" inputMode="decimal" defaultValue="0" required /></label>
              <label>{t("Months")}<input name="months" type="number" min={1} max={480} defaultValue={12} required /></label>
              <label>{t("Money received on")}<input name="receivedOn" type="date" defaultValue={today} required /></label>
              <label>{t("First instalment due")}<input name="firstDue" type="date" required /></label>
              <label>{t("Paid through")}<select name="journalId">{journals.filter((j) => j.is_active && (j.kind === "bank" || j.kind === "cash")).map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
              <label>{t("Loan account")}<select name="loanAccountId" defaultValue={accounts.find((a) => a.code === "2400")?.id}>{accounts.filter((a) => a.type === "liability").map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
              <label>{t("Interest account")}<select name="interestAccountId" defaultValue={(accounts.find((a) => a.type === "expense" && /interest|finance cost/i.test(a.name)) ?? accounts.find((a) => a.code === "5700"))?.id}>{accounts.filter((a) => a.type === "expense").map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
              <label>{t("Outlet")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            </div>
          </Form>
        </AddDialog>
      )}
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Loan")}</th><th>{t("Lender")}</th><th style={right}>{t("Borrowed")}</th><th style={right}>{t("Rate")}</th><th>{t("Instalments")}</th><th style={right}>{t("Interest paid")}</th><th style={right}>{t("Still owed")}</th><th>{t("Next due")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>
          {loans.map((l) => (
            <tr key={l.id}>
              <td><Link href={`/accounting/loans/${l.id}`}>{l.name}</Link></td>
              <td>{l.party ?? ""}</td>
              <td className="num" style={right}>{g(l.amount)}</td>
              <td className="num" style={right}>{Number(l.rate)}%</td>
              <td>{l.instalments_paid}/{l.months}</td>
              <td className="num" style={right}>{g(l.interest_paid)}</td>
              <td className="num" style={right}>{g(l.outstanding)}</td>
              <td>{l.state === "running" ? l.next_due ?? "" : ""}{l.state === "running" && l.next_due && l.next_due < today && <> <span className="badge warn">{t("Due")}</span></>}</td>
              <td><span className={`badge ${l.state === "running" ? "ok" : ""}`}>{STATE[l.state]}</span></td>
            </tr>
          ))}
          {loans.length === 0 && <tr><td colSpan={9} className="muted">{t("No loans yet. Add one to keep its repayment schedule and book each instalment.")}</td></tr>}
        </tbody>
        {loans.some((l) => l.state !== "draft") && (
          <tfoot><tr><td colSpan={2}><b>{t("Total")}</b></td><td className="num" style={right}><b>{g(totals.amount)}</b></td><td /><td /><td className="num" style={right}><b>{g(totals.interest_paid)}</b></td><td className="num" style={right}><b>{g(totals.outstanding)}</b></td><td colSpan={2} /></tr></tfoot>
        )}
      </table></div>
    </main>
  );
}
