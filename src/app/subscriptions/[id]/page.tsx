import Link from "next/link";
import { notFound } from "next/navigation";
import { listCloseReasons, getSubscription, listPlans } from "@modules/subscriptions/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { StatusBar } from "../../ui/page-header";
import { ControlPanel } from "../../ui/kit/control-panel";
import { Chatter } from "../../ui/kit/chatter";
import { LinesEditor } from "../lines-editor";
import { billNowAction, closeAction, deleteSubscriptionAction, pauseAction, resumeAction, saveSubscriptionAction, startAction } from "../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function SubscriptionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const sub = await getSubscription(s, id).catch(() => notFound());
  const [plans, { rows: customers }, canWrite, canDelete, canBill, reasons] = await Promise.all([listPlans(s, true), listParties(s, { pageSize: 300 }), userCan(s, "subscriptions.subscription", "write"), userCan(s, "subscriptions.subscription", "delete"), userCan(s, "subscriptions.subscription", "bill"), listCloseReasons(s).catch(() => [])]);
  const idField = <input type="hidden" name="id" value={sub.id} />;
  const draft = sub.state === "draft";
  const live = sub.state !== "closed";
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Subscriptions"), href: "/subscriptions" }, { label: sub.number }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canWrite && draft && <Form action={startAction} submit={t("Start billing")} className="">{idField}</Form>}
          {canBill && sub.state === "active" && <Form action={billNowAction} submit={t("Invoice next period now")} className="">{idField}</Form>}
          {canWrite && sub.state === "active" && <Form action={pauseAction} submit={t("Pause")} className="">{idField}</Form>}
          {canWrite && sub.state === "paused" && <Form action={resumeAction} submit={t("Resume")} className="">{idField}</Form>}
          {canWrite && live && <Form action={closeAction} submit={t("Close")} className="inline-row" tone="ghost">{idField}<select name="reasonId" aria-label={t("Why is it closing?")}><option value="">{t("Why is it closing?")}</option>{reasons.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select><input name="reason" maxLength={150} placeholder={t("A few words (optional)")} aria-label={t("A few words (optional)")} /></Form>}
          {canDelete && draft && <RowMenu><Form action={deleteSubscriptionAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
        </div><StatusBar steps={[{ key: "draft", label: t("Draft") }, { key: "active", label: t("Active") }, { key: "paused", label: t("Paused") }, { key: "closed", label: t("Closed") }]} current={sub.state} /></div>
      </ControlPanel>
      <p className="lead"><strong>{sub.customer_name}</strong> · {sub.plan_name} · {t("{amount} each period", { amount: sub.amount })}{sub.state === "active" ? ` · ${t("next invoice {date}", { date: sub.next_invoice_date })}` : ""}</p>
      {sub.last_error && <p><span className="badge bad">{t("Failed to bill")}</span> {sub.last_error}</p>}
      {sub.close_reason && <p className="muted">{sub.close_reason}</p>}
      <div className="rec">
        <div>
          {canWrite && live ? (
            <div className="card"><Form action={saveSubscriptionAction} submit={t("Save")}>
              {idField}{draft && <input type="hidden" name="draft" value="1" />}
              {draft ? (
                <>
                  <label>{t("Customer")}<select name="customerId" defaultValue={sub.customer_id}>{customers.filter((c) => c.is_customer).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
                  <label>{t("Plan")}<select name="planId" defaultValue={sub.plan_id}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                  <label>{t("First invoice on")}<input name="startDate" type="date" defaultValue={sub.start_date} /></label>
                </>
              ) : <><input type="hidden" name="customerId" value="" /><input type="hidden" name="planId" value="" /><input type="hidden" name="startDate" value="" /></>}
              <label>{t("Ends on (optional)")}<input name="endDate" type="date" defaultValue={sub.end_date ?? ""} /></label>
              <label>{t("Payment due after (days)")}<input name="termsDays" type="number" min={0} defaultValue={sub.terms_days} /></label>
              <label className="inline"><input type="checkbox" name="autoPost" defaultChecked={sub.auto_post} /> {t("Confirm each invoice automatically")}</label>
              <LinesEditor lines={sub.lines} />
            </Form></div>
          ) : (
            <div className="scroll"><table className="data"><thead><tr><th>{t("What is billed")}</th><th className="num">{t("Quantity")}</th><th className="num">{t("Unit price")}</th><th className="num">{t("Total")}</th></tr></thead>
              <tbody>{sub.lines.map((l) => <tr key={l.id}><td>{l.description}</td><td className="num">{l.qty}</td><td className="num">{l.unit_price}</td><td className="num">{l.line_total}</td></tr>)}</tbody></table></div>
          )}
          <h2>{t("Invoices")}</h2>
          <div className="scroll"><table className="data"><thead><tr><th>{t("Period")}</th><th>{t("Invoice")}</th></tr></thead>
            <tbody>{sub.billed.map((b) => <tr key={b.invoice_id}><td>{b.period_from} → {b.period_to}</td><td><Link href={`/billing/${b.invoice_id}`}>{b.number ?? t("Draft")}</Link></td></tr>)}
              {sub.billed.length === 0 && <tr><td colSpan={2} className="muted">{t("Nothing invoiced yet.")}</td></tr>}</tbody></table></div>
        </div>
        <Chatter session={s} entity="subscriptions.subscription" recordId={id} />
      </div>
    </main>
  );
}
