import { notFound } from "next/navigation";
import { getExpense, listCategories } from "@modules/expenses/service";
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
import { decideExpenseAction, deleteExpenseAction, payExpenseAction, saveExpenseAction, submitExpenseAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const x = await getExpense(s, id).catch(() => notFound());
  const [cats, canDecide, canPay] = await Promise.all([listCategories(s), userCan(s, "expenses.expense", "approve"), userCan(s, "expenses.expense", "pay")]);
  const hasAccounting = (await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT 1 FROM module_state WHERE module = 'expenses_accounting' AND state = 'installed'")).rowCount)) === 1;
  const journals = hasAccounting && canPay && x.state === "approved" ? (await listJournals(s).catch(() => [])).filter((j) => j.kind === "bank" || j.kind === "cash") : [];
  const mine = x.user_id === s.userId;
  const editable = (x.state === "draft" || x.state === "refused") && (mine || canPay);
  const idField = <input type="hidden" name="id" value={x.id} />;
  const steps = [{ key: "draft", label: t("Draft") }, { key: "submitted", label: t("Waiting") }, { key: "approved", label: t("Approved") }, { key: "paid", label: t("Paid back") }];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Expenses"), href: "/expenses" }, { label: x.number }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {editable && x.state === "draft" && <Form action={submitExpenseAction} submit={t("Send for approval")} className="">{idField}</Form>}
          {editable && x.state === "refused" && <Form action={submitExpenseAction} submit={t("Send again")} className="">{idField}</Form>}
          {canDecide && x.state === "submitted" && !mine && <Form action={decideExpenseAction} submit={t("Approve")} className="">{idField}<input type="hidden" name="decision" value="approve" /></Form>}
          {canDecide && x.state === "submitted" && !mine && <Form action={decideExpenseAction} submit={t("Refuse")} className="">{idField}<input type="hidden" name="decision" value="refuse" /><input name="note" required placeholder={t("Why?")} /></Form>}
          {canPay && x.state === "approved" && (
            <Form action={payExpenseAction} submit={t("Pay back")} className="">{idField}
              {journals.length > 0 && <select name="journalId" aria-label={t("Pay from")}>{journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select>}
            </Form>
          )}
          {x.state === "draft" && (mine || canPay) && <Form action={deleteExpenseAction} submit={t("Delete")} className="">{idField}</Form>}
        </div>
        <StatusBar steps={steps} current={x.state === "refused" ? "draft" : x.state} /></div>
      </ControlPanel>
      <p className="lead">{x.employee_name} · {x.category_name} · <strong>{x.amount}</strong>{x.approver_name ? ` · ${t("goes to {name}", { name: x.approver_name })}` : ""}</p>
      {x.state === "refused" && <p role="status" className="badge bad msg">{t("Refused: {reason}", { reason: x.decision_note ?? "" })}</p>}
      <div className="rec">
        <div>
          {editable ? (
            <div className="card"><Form action={saveExpenseAction} submit={t("Save")}>
              {idField}
              <label>{t("What was it for?")}<input name="description" required defaultValue={x.description} /></label>
              <label>{t("Category")}<select name="categoryId" defaultValue={x.category_id}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label>{t("Date")}<input name="expenseDate" type="date" defaultValue={x.expense_date} required /></label>
              <label>{t("Amount")}<input name="amount" inputMode="decimal" defaultValue={x.amount} required /></label>
            </Form></div>
          ) : (
            <div className="card"><dl className="facts"><div><dt>{t("What was it for?")}</dt><dd>{x.description}</dd></div><div><dt>{t("Date")}</dt><dd>{x.expense_date}</dd></div><div><dt>{t("Amount")}</dt><dd>{x.amount}</dd></div>{x.paid_on && <div><dt>{t("Paid back on")}</dt><dd>{x.paid_on}</dd></div>}</dl></div>
          )}
          <Attachments session={s} entity="expenses.expense" recordId={id} title="Receipts" />
        </div>
        <Chatter session={s} entity="expenses.expense" recordId={id} />
      </div>
    </main>
  );
}
