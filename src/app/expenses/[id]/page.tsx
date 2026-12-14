import Link from "next/link";
import { notFound } from "next/navigation";
import { getExpense, listCategories, listExpenses } from "@modules/expenses/service";
import { listJournals } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { StatusBar } from "../../ui/page-header";
import { ControlPanel } from "../../ui/kit/control-panel";
import { Chatter } from "../../ui/kit/chatter";
import { Attachments } from "../../ui/attachments";
import { decideExpenseAction, deleteExpenseAction, payExpenseAction, resetExpenseAction, saveExpenseAction, splitExpenseAction, submitExpenseAction } from "../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";
import { ClaimFields } from "../claim-fields";

export const dynamic = "force-dynamic";

export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const x = await getExpense(s, id).catch(() => notFound());
  const [cats, canDecide, canPay, parts] = await Promise.all([
    listCategories(s), userCan(s, "expenses.expense", "approve"), userCan(s, "expenses.expense", "pay"),
    x.split_count > 0 || x.split_from_id ? listExpenses(s, { splitFamily: x.split_from_id ?? x.id, pageSize: 20 }).then((r) => r.rows.filter((p) => p.id !== x.id)) : Promise.resolve([]),
  ]);
  const hasAccounting = (await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT 1 FROM module_state WHERE module = 'expenses_accounting' AND state = 'installed'")).rowCount)) === 1;
  const journals = hasAccounting && canPay && x.state === "approved" ? (await listJournals(s).catch(() => [])).filter((j) => j.kind === "bank" || j.kind === "cash") : [];
  const mine = x.user_id === s.userId;
  const editable = (x.state === "draft" || x.state === "refused") && (mine || canPay);
  const mayDecide = canDecide && x.state === "submitted" && !mine;
  const mayReset = (x.state === "submitted" || x.state === "refused") && (mine || canDecide);
  const idField = <input type="hidden" name="id" value={x.id} />;
  const STATE = { draft: t("Draft"), submitted: t("Submitted"), approved: t("Approved"), paid: t("Paid"), refused: t("Refused") };
  const flow = x.payer === "company" ? (["draft", "submitted", "paid"] as const) : (["draft", "submitted", "approved", "paid"] as const);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Expenses"), href: "/expenses" }, { label: x.description }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {editable && x.state === "draft" && <Form action={submitExpenseAction} submit={t("Submit")} className="">{idField}</Form>}
          {mayDecide && <Form action={decideExpenseAction} submit={t("Approve")} className="">{idField}<input type="hidden" name="decision" value="approve" /></Form>}
          {mayDecide && (
            <details className="addpop leave-pop"><summary className="btn ghost">{t("Refuse")}</summary>
              <div className="addpop-body"><Form action={decideExpenseAction} submit={t("Refuse")} tone="ghost">{idField}<input type="hidden" name="decision" value="refuse" /><label>{t("Why?")}<textarea name="note" rows={2} required maxLength={500} /></label></Form></div>
            </details>
          )}
          {canPay && x.state === "approved" && (
            <Form action={payExpenseAction} submit={t("Pay back")} className="inline-row">{idField}
              {journals.length > 0 && <select name="journalId" aria-label={t("Pay from")}>{journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select>}
            </Form>
          )}
          {mayReset && <Form action={resetExpenseAction} submit={t("Reset to draft")} className="" tone="ghost">{idField}</Form>}
          {x.state === "draft" && (mine || canPay) && !x.unit_price && (
            <details className="addpop leave-pop"><summary className="btn ghost">{t("Split")}</summary>
              <div className="addpop-body">
                <p className="muted">{t("Split one receipt into several claims, for example a hotel bill with meals on it. The parts must add up to {amount}.", { amount: x.amount })}</p>
                <Form action={splitExpenseAction} submit={t("Split")}>{idField}
                  {[0, 1, 2].map((i) => (
                    <div className="split-row" key={i}>
                      <input name="partDescription" placeholder={t("Description")} defaultValue={i === 0 ? x.description : ""} aria-label={t("Description")} />
                      <select name="partCategory" defaultValue={x.category_id} aria-label={t("Category")}>{cats.filter((c) => !c.unit_cost).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                      <input name="partAmount" inputMode="decimal" placeholder={t("Amount")} required={i < 2} aria-label={t("Amount")} style={{ width: 110 }} />
                    </div>
                  ))}
                </Form>
              </div>
            </details>
          )}
          {x.state === "draft" && (mine || canPay) && <RowMenu><Form action={deleteExpenseAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
        </div>
        {x.state === "refused"
          ? <StatusBar steps={[{ key: "refused", label: STATE.refused }]} current="refused" cancelled />
          : <StatusBar steps={flow.map((k) => ({ key: k, label: STATE[k] }))} current={x.state} />}
        </div>
      </ControlPanel>
      <div className="rec">
        <div>
          <div className="rsheet">
            <h1 className="sheet-title"><small>{x.number}</small>{x.description}</h1>
            {x.state === "refused" && <p role="status" className="note">{t("Refused: {reason}", { reason: x.decision_note ?? "" })} {mine && t("Change it and send it again, or delete it.")}</p>}
            {editable ? (
              <Form key={x.updated_at} action={saveExpenseAction} submit={t("Save")}>
                {idField}
                <ClaimFields cats={cats} defaults={{ description: x.description, categoryId: x.category_id, expenseDate: x.expense_date, amount: x.amount, quantity: String(Number(x.quantity)), payer: x.payer, notes: x.notes }} />
              </Form>
            ) : (
              <div className="panel-cols">
                <dl className="kv">
                  <div><dt>{t("Category")}</dt><dd>{x.category_name}</dd></div>
                  {x.unit_price && <div><dt>{t("Quantity")}</dt><dd className="num">{Number(x.quantity)} {x.unit_label ?? ""} × {x.unit_price}</dd></div>}
                  <div><dt>{t("Total")}</dt><dd className="num"><strong>{x.amount}</strong></dd></div>
                  <div><dt>{t("Employee")}</dt><dd><Link href={`/hr/employees/${x.employee_id}`}>{x.employee_name}</Link></dd></div>
                  <div><dt>{t("Paid by")}</dt><dd>{x.payer === "company" ? t("Company (card or bank)") : t("Employee (to be paid back)")}</dd></div>
                  {x.notes && <div><dt>{t("Notes")}</dt><dd>{x.notes}</dd></div>}
                </dl>
                <dl className="kv">
                  <div><dt>{t("Date")}</dt><dd>{x.expense_date}</dd></div>
                  <div><dt>{t("Department")}</dt><dd>{x.department_name ?? "—"}</dd></div>
                  <div><dt>{t("Approver")}</dt><dd>{x.approver_name ?? "—"}</dd></div>
                  {x.decided_at && <div><dt>{t("Decided")}</dt><dd>{x.decided_at.slice(0, 16).replace("T", " ")}</dd></div>}
                  {x.paid_on && <div><dt>{x.payer === "company" ? t("Paid on") : t("Paid back on")}</dt><dd>{x.paid_on}</dd></div>}
                  {x.move_id && hasAccounting && <div><dt>{t("Journal entry")}</dt><dd><Link href={`/accounting/entries/${x.move_id}`}>{t("Open")}</Link></dd></div>}
                </dl>
              </div>
            )}
            {parts.length > 0 && (
              <p className="muted">{t("Split with")}: {parts.map((p, i) => <span key={p.id}>{i > 0 && ", "}<Link href={`/expenses/${p.id}`}>{p.number}</Link> ({p.amount})</span>)}</p>
            )}
          </div>
          <Attachments session={s} entity="expenses.expense" recordId={id} title="Receipts" />
        </div>
        <Chatter session={s} entity="expenses.expense" recordId={id} />
      </div>
    </main>
  );
}
