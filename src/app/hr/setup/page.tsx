import { getWeekend, listDepartments, listHolidays, listJobs, listLeaveTypes } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { addHolidayAction, deleteDepartmentAction, deleteHolidayAction, deleteJobAction, saveDepartmentAction, saveJobAction, saveLeaveTypeAction, weekendAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function HrSetup() {
  const s = await requireSession();
  const t = await getT();
  const [departments, jobs, types, holidays, weekend, canEdit] = await orNotFound(Promise.all([listDepartments(s), listJobs(s), listLeaveTypes(s, true), listHolidays(s), getWeekend(s), userCan(s, "hr.department", "create")]));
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
      <h2>{t("Weekend")}</h2>
      <p className="muted">{t("Days that are not working days. Time off is counted without them.")}</p>
      {canEdit ? <div className="card"><Form action={weekendAction} submit={t("Save")}>{days.map(([n, name]) => <label className="inline" key={n}><input type="checkbox" name="day" value={n} defaultChecked={weekend.includes(n)} /> {name}</label>)}</Form></div> : <p>{weekend.map((n) => days[n]![1]).join(", ")}</p>}
      <h2>{t("Company holidays")}</h2>
      <ul className="plain">{holidays.map((h) => <li key={h.id}>{h.day} · {h.name} {canEdit && del(deleteHolidayAction, h.id)}</li>)}</ul>
      {canEdit && <div className="card"><Form action={addHolidayAction} submit={t("Add a holiday")}><label>{t("Date")}<input name="day" type="date" required /></label><label>{t("Name")}<input name="name" required /></label></Form></div>}
    </main>
  );
}
