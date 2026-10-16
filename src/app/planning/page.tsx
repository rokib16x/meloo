import Link from "next/link";
import { listRoles, listSlots, listTemplates, plannedHours } from "@modules/planning/service";
import { listEmployees } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { applyTemplateAction, claimSlotAction, copyWeekAction, createSlotAction, deleteSlotAction, publishWeekAction } from "./actions";

export const dynamic = "force-dynamic";
const day = (iso: string) => iso.slice(0, 10);
const hm = (iso: string) => new Date(iso).toISOString().slice(11, 16);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const mondayOf = (d: string) => { const x = new Date(`${d}T00:00:00Z`); return addDays(d, -((x.getUTCDay() + 6) % 7)); };

export default async function PlanningPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const today = new Date().toISOString().slice(0, 10);
  const monday = mondayOf(sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? sp.week : today);
  const sunday = addDays(monday, 6);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const [slots, canPlan] = await orNotFound(Promise.all([listSlots(s, { from: monday, to: sunday }), userCan(s, "planning.slot", "create")]));
  const [hours, employees, roles, templates] = canPlan ? await Promise.all([plannedHours(s, monday, sunday), listEmployees(s, { state: "active", pageSize: 200 }), listRoles(s), listTemplates(s)]) : [[], { rows: [] }, [], []];
  const people = [...new Map(slots.filter((x) => x.employee_id).map((x) => [x.employee_id!, x.employee_name ?? ""])).entries()];
  const open = slots.filter((x) => !x.employee_id);
  const cell = (list: typeof slots) => list.map((x) => (
    <div key={x.id} className={`badge ${x.status === "draft" ? "" : "ok"}`} style={{ display: "block", marginBottom: 4 }} title={x.note ?? ""}>
      {hm(x.starts_at)}–{hm(x.ends_at)}{x.role_name ? ` · ${x.role_name}` : ""}{x.conflict ? ` ⚠ ${x.conflict}` : ""}
      {canPlan && <form action={deleteSlotAction} style={{ display: "inline" }}><input type="hidden" name="id" value={x.id} /><button className="btn ghost small" aria-label={t("Delete")} type="submit">×</button></form>}
      {!x.employee_id && !canPlan && <Form action={claimSlotAction} submit={t("Take it")} className=""><input type="hidden" name="id" value={x.id} /></Form>}
    </div>
  ));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Planning") }, { label: `${monday} → ${sunday}` }]} actions={<><Link className="btn ghost" href={`/planning?week=${addDays(monday, -7)}`}>‹ {t("Previous week")}</Link><Link className="btn ghost" href={`/planning?week=${addDays(monday, 7)}`}>{t("Next week")} ›</Link></>} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Who")}</th>{days.map((d) => <th key={d}>{new Date(`${d}T00:00:00Z`).toISOString().slice(5, 10)}</th>)}{canPlan && <th className="num">{t("Hours")}</th>}</tr></thead>
        <tbody>
          {open.length > 0 && <tr><th scope="row">{t("Open shifts")}</th>{days.map((d) => <td key={d}>{cell(open.filter((x) => day(x.starts_at) === d))}</td>)}{canPlan && <td />}</tr>}
          {people.map(([id, name]) => (
            <tr key={id}><th scope="row">{name}</th>{days.map((d) => <td key={d}>{cell(slots.filter((x) => x.employee_id === id && day(x.starts_at) === d))}</td>)}{canPlan && <td className="num">{hours.find((h) => h.employee_id === id)?.hours ?? ""}</td>}</tr>
          ))}
          {slots.length === 0 && <tr><td colSpan={9} className="muted">{t("No shifts this week.")}</td></tr>}
        </tbody>
      </table></div>
      {canPlan && (
        <>
          <div className="toolbar" style={{ marginTop: 12 }}>
            <Form action={publishWeekAction} submit={t("Publish this week")} className=""><input type="hidden" name="from" value={monday} /><input type="hidden" name="to" value={sunday} /></Form>
            <Form action={copyWeekAction} submit={t("Copy this week to next week")} className=""><input type="hidden" name="from" value={monday} /><input type="hidden" name="to" value={addDays(monday, 7)} /></Form>
          </div>
          {templates.length > 0 && (
            <div className="card" style={{ maxWidth: 520, marginTop: 12 }}><h3>{t("Add shifts from a template")}</h3>
              <Form action={applyTemplateAction} submit={t("Add the shifts")}>
                <label>{t("Template")}<select name="templateId" required>{templates.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.start_time}–{x.end_time}{x.role_name ? `, ${x.role_name}` : ""})</option>)}</select></label>
                <label>{t("Who")}<select name="employeeId"><option value="">{t("Nobody (open shift)")}</option>{employees.rows.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
                <label>{t("From")}<input type="date" name="from" required defaultValue={monday} /></label>
                <label>{t("To")}<input type="date" name="to" required defaultValue={sunday} /></label>
                <fieldset><legend>{t("On these days")}</legend>
                  {[[1, t("Mon")], [2, t("Tue")], [3, t("Wed")], [4, t("Thu")], [5, t("Fri")], [6, t("Sat")], [0, t("Sun")]].map(([n, l]) => <label key={n} className="inline"><input type="checkbox" name="weekday" value={n} defaultChecked={n !== 5 && n !== 6} /> {l}</label>)}
                </fieldset>
              </Form>
            </div>
          )}
          <div className="card" style={{ maxWidth: 520, marginTop: 12 }}><h3>{t("Add a shift")}</h3>
            <Form action={createSlotAction} submit={t("Add shift")}>
              <label>{t("Who")}<select name="employeeId"><option value="">{t("Nobody (open shift)")}</option>{employees.rows.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
              <label>{t("Role")}<select name="roleId"><option value="" />{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
              <label>{t("Starts")}<input type="datetime-local" name="startsAt" required defaultValue={`${monday}T09:00`} /></label>
              <label>{t("Ends")}<input type="datetime-local" name="endsAt" required defaultValue={`${monday}T17:00`} /></label>
              <label>{t("Note")}<input name="note" maxLength={300} /></label>
            </Form>
          </div>
        </>
      )}
    </main>
  );
}
