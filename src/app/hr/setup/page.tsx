import { listAccrualPlans } from "@modules/hr/accrual";
import { getWeekend, listDepartments, listHolidays, listJobs, listLeaveTypes } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { addHolidayAction, deleteAccrualPlanAction, runAccrualsAction, saveAccrualPlanAction, deleteDepartmentAction, deleteHolidayAction, deleteJobAction, saveDepartmentAction, saveJobAction, saveLeaveTypeAction, weekendAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function HrSetup() {
  const s = await requireSession();
  const t = await getT();
  const [departments, jobs, types, holidays, weekend, canEdit, plans] = await orNotFound(Promise.all([listDepartments(s), listJobs(s), listLeaveTypes(s, true), listHolidays(s), getWeekend(s), userCan(s, "hr.department", "create"), listAccrualPlans(s)]));
  const days = [[0, t("Sunday")], [1, t("Monday")], [2, t("Tuesday")], [3, t("Wednesday")], [4, t("Thursday")], [5, t("Friday")], [6, t("Saturday")]] as const;
  const del = (action: (f: FormData) => Promise<void>, id: string) => <form action={action}><input type="hidden" name="id" value={id} /><button className="btn ghost small" type="submit">{t("Delete")}</button></form>;
  return (
    <main style={{ maxWidth: 820 }}>
      <ControlPanel crumbs={[{ label: t("People"), href: "/hr" }, { label: t("Setup") }]} />
      <h2>{t("Departments")}</h2>
      <ul className="plain">{departments.map((d) => <li key={d.id}>{d.name} {canEdit && del(deleteDepartmentAction, d.id)}</li>)}</ul>
      {canEdit && <div className="card"><Form action={saveDepartmentAction} submit={t("Add a department")}><label>{t("Name")}<input name="name" required /></label></Form></div>}
      <h2>{t("Jobs")}</h2>
      <ul className="plain">{jobs.map((j) => <li key={j.id}>{j.name} {canEdit && del(deleteJobAction, j.id)}</li>)}</ul>
      {canEdit && <div className="card"><Form action={saveJobAction} submit={t("Add a job")}><label>{t("Title")}<input name="name" required /></label><label>{t("Department")}<select name="departmentId"><option value="">—</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label></Form></div>}
      <h2>{t("Kinds of leave")}</h2>
      <ul className="plain">{types.map((x) => <li key={x.id}>{x.name} <span className="muted">{[x.paid ? t("paid") : t("unpaid"), x.needs_approval ? t("needs approval") : t("no approval needed"), x.needs_allocation ? t("limited by an allocation") : ""].filter(Boolean).join(" · ")}</span></li>)}</ul>
      {canEdit && <div className="card"><Form action={saveLeaveTypeAction} submit={t("Add a kind of leave")}>
        <label>{t("Name")}<input name="name" required /></label>
        <label className="inline"><input type="checkbox" name="paid" defaultChecked /> {t("Paid")}</label>
        <label className="inline"><input type="checkbox" name="needsApproval" defaultChecked /> {t("Needs approval")}</label>
        <label className="inline"><input type="checkbox" name="needsAllocation" /> {t("Limited by an allocation of days")}</label>
      </Form></div>}
      <h2>{t("Leave that builds up")}</h2>
      <p className="muted">{t("A plan adds some days of a kind of leave every month for each person who has worked long enough. Months that were missed are made up, and a month is never credited twice.")}</p>
      {plans.map((p) => (
        <div className="card" key={p.id}>
          {canEdit ? (
            <>
              <Form action={saveAccrualPlanAction} submit={t("Save")}>
                <input type="hidden" name="id" value={p.id} />
                <label>{t("Name")}<input name="name" required maxLength={80} defaultValue={p.name} /></label>
                <label>{t("Kind of leave")}<select name="typeId" defaultValue={p.type_id}>{types.filter((x) => x.is_active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                <label>{t("Days each month")}<input name="daysPerMonth" required inputMode="decimal" defaultValue={String(Number(p.days_per_month))} /></label>
                <label>{t("Starts earning after (months of service)")}<input name="afterMonths" type="number" min={0} max={120} defaultValue={p.after_months} /></label>
                <label>{t("First month")}<input name="startsOn" type="date" required defaultValue={p.starts_on} /></label>
                <label className="inline"><input type="checkbox" name="isActive" defaultChecked={p.is_active} /> {t("In use")}</label>
                <p className="muted">{t("Credited so far: {n}", { n: p.credited })}</p>
              </Form>
              {del(deleteAccrualPlanAction as never, p.id)}
            </>
          ) : <p>{p.name} · {p.type_name} · {Number(p.days_per_month)} {t("days a month")}</p>}
        </div>
      ))}
      {canEdit && <div className="card"><Form action={saveAccrualPlanAction} submit={t("Add a plan")}>
        <label>{t("Name")}<input name="name" required maxLength={80} /></label>
        <label>{t("Kind of leave")}<select name="typeId">{types.filter((x) => x.is_active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>{t("Days each month")}<input name="daysPerMonth" required inputMode="decimal" placeholder="1.5" /></label>
        <label>{t("Starts earning after (months of service)")}<input name="afterMonths" type="number" min={0} max={120} defaultValue={0} /></label>
        <label>{t("First month")}<input name="startsOn" type="date" required /></label>
      </Form></div>}
      {canEdit && plans.length > 0 && <Form action={runAccrualsAction} submit={t("Credit what is due now")} className="">{null}</Form>}
      <h2>{t("Weekend")}</h2>
      <p className="muted">{t("Days that are not working days. Time off is counted without them.")}</p>
      {canEdit ? <div className="card"><Form action={weekendAction} submit={t("Save")}>{days.map(([n, name]) => <label className="inline" key={n}><input type="checkbox" name="day" value={n} defaultChecked={weekend.includes(n)} /> {name}</label>)}</Form></div> : <p>{weekend.map((n) => days[n]![1]).join(", ")}</p>}
      <h2>{t("Company holidays")}</h2>
      <ul className="plain">{holidays.map((h) => <li key={h.id}>{h.day} · {h.name} {canEdit && del(deleteHolidayAction, h.id)}</li>)}</ul>
      {canEdit && <div className="card"><Form action={addHolidayAction} submit={t("Add a holiday")}><label>{t("Date")}<input name="day" type="date" required /></label><label>{t("Name")}<input name="name" required /></label></Form></div>}
    </main>
  );
}
