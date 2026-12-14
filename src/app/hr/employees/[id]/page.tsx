import { notFound } from "next/navigation";
import { balances, departureReasons, employeeTypes, getEmployee, getPrivate, listDepartments, listEmployees, listJobs, listLeave, listWorkLocations } from "@modules/hr/service";
import { addResumeLineAction, removeResumeLineAction, setEmployeeSkillAction } from "../../actions";
import { employeeSkills, listResume, listSkills } from "@modules/hr/skills";
import { requireSession } from "@/platform/auth/next";
import { catalogue } from "@modules/index";
import { listFiles } from "@/platform/files/service";
import { withTenant } from "@/platform/db/tx";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { Chatter } from "../../../ui/kit/chatter";
import { StatButtons } from "../../../ui/kit/stat-buttons";
import { listPlans } from "@modules/hr/plans";
import { listContracts, listSlips } from "@modules/payroll/service";
import { listExpenses } from "@modules/expenses/service";
import { listSlots } from "@modules/planning/service";
import { Attachments } from "../../../ui/attachments";
import { ProfileShell } from "../../profile-shell";
import { ResumePanel } from "../../resume-panel";
import { ProfileHeader, ProfilePanels } from "../../profile-form";
import { deleteEmployeeAction, employeeStateAction, launchPlanAction, saveEmployeeAction } from "../../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const emp = await getEmployee(s, id).catch(() => notFound());
  const [canEdit, canDelete, priv, bal, departments, jobs, people, recent] = await Promise.all([
    userCan(s, "hr.employee", "write"), userCan(s, "hr.employee", "delete"), getPrivate(s, id).catch(() => null), balances(s, id).catch(() => []),
    listDepartments(s), listJobs(s), listEmployees(s, { state: "active", pageSize: 200 }), listLeave(s, { employeeId: id, pageSize: 8 }).catch(() => ({ rows: [], total: 0 })),
  ]);
  const reports = (await listEmployees(s, { managerId: id, state: "active", pageSize: 12 }).catch(() => ({ rows: [] }))).rows;
  const [mySkills, allSkills, resume] = await Promise.all([employeeSkills(s, id).catch(() => []), listSkills(s).catch(() => []), listResume(s, id).catch(() => null)]);
  const accounts = canEdit ? await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT u.id, u.name FROM app_user u WHERE u.is_active AND (NOT EXISTS (SELECT 1 FROM hr_employee e WHERE e.user_id = u.id) OR u.id = $1) ORDER BY u.name", [emp.user_id])).rows as { id: string; name: string }[]) : [];
  const [locations, types, reasons] = await Promise.all([listWorkLocations(s).catch(() => []), employeeTypes.list(s).catch(() => []), departureReasons.list(s).catch(() => [])]);
  // Counts from other apps, only when the app is installed and this person may read it (an app that isn't installed grants nothing).
  const today = new Date().toISOString().slice(0, 10);
  const [canSlips, canContracts, canClaims, canShifts] = await Promise.all([userCan(s, "payroll.slip", "read"), userCan(s, "payroll.contract", "read"), userCan(s, "expenses.expense", "read"), userCan(s, "planning.slot", "read")]);
  const [slips, contracts, claims, shifts] = await Promise.all([
    canSlips ? listSlips(s, { employeeId: id }).then((r) => r.length).catch(() => null) : null,
    canContracts ? listContracts(s, { employeeId: id }).then((r) => r.length).catch(() => null) : null,
    canClaims ? listExpenses(s, { employeeId: id, pageSize: 1 }).then((r) => r.total).catch(() => null) : null,
    canShifts ? listSlots(s, { employeeId: id, from: today, pageSize: 200 }).then((r) => r.length).catch(() => null) : null,
  ]);
  const appStats = [
    ...(slips !== null ? [{ label: t("Payslips"), count: slips, href: `/payroll?employee=${id}` }] : []),
    ...(contracts !== null ? [{ label: t("Contracts"), count: contracts, href: `/payroll/contracts?employee=${id}` }] : []),
    ...(claims !== null ? [{ label: t("Expenses"), count: claims, href: `/expenses?q=${encodeURIComponent(emp.name)}` }] : []),
    ...(shifts !== null ? [{ label: t("Planned shifts"), count: shifts, href: "/planning" }] : []),
  ];
  const plans = canEdit ? await listPlans(s, true).catch(() => []) : [];
  const docs = (await listFiles(s, catalogue, "hr.employee", id).catch(() => null))?.length ?? 0;
  const order = people.rows.map((x) => x.id);
  const at = order.indexOf(id);
  const byId = new Map(people.rows.map((x) => [x.id, x]));
  const ancestors: { id: string; name: string; job_title: string | null; job_name: string | null; photo: string | null; reports: number }[] = [];
  for (let m = emp.manager_id ? byId.get(emp.manager_id) : undefined; m && ancestors.length < 8 && !ancestors.some((a) => a.id === m!.id); m = m.manager_id ? byId.get(m.manager_id) : undefined) ancestors.unshift({ id: m.id, name: m.name, job_title: m.job_title, job_name: m.job_name, photo: m.photo, reports: m.reports });
  const idField = <input type="hidden" name="id" value={emp.id} />;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Employees"), href: "/hr" }, { label: emp.name }]}
        record={at >= 0 ? { index: at + 1, total: order.length, prev: at > 0 ? `/hr/employees/${order[at - 1]}` : undefined, next: at < order.length - 1 ? `/hr/employees/${order[at + 1]}` : undefined } : undefined}>
        <div className="rec-head no-print"><div className="toolbar">
          {canEdit && emp.state === "active" && (
            <details className="addpop leave-pop"><summary className="btn">{t("Mark as left")}</summary>
              <div className="addpop-body">
                <Form action={employeeStateAction} submit={t("Mark as left")}>
                  {idField}<input type="hidden" name="state" value="left" />
                  <label>{t("Reason")}<select name="reasonId"><option value="">—</option>{reasons.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
                  <label>{t("Last day")}<input type="date" name="on" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
                  <label>{t("Note")}<textarea name="note" rows={2} maxLength={500} /></label>
                </Form>
              </div>
            </details>
          )}
          {plans.length > 0 && (
            <details className="addpop leave-pop"><summary className="btn ghost">{t("Launch plan")}</summary>
              <div className="addpop-body">
                <Form action={launchPlanAction} submit={t("Launch")}>
                  <input type="hidden" name="employeeId" value={emp.id} />
                  <label>{t("Plan")}<select name="planId" defaultValue={plans.find((p) => p.kind === (emp.state === "left" ? "offboarding" : "onboarding"))?.id}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.steps.length})</option>)}</select></label>
                  <p className="muted">{t("Each step becomes a planned activity on this record.")}</p>
                </Form>
              </div>
            </details>
          )}
          {canEdit && emp.state === "left" && <Form action={employeeStateAction} submit={t("Mark as working here")} className="">{idField}<input type="hidden" name="state" value="active" /></Form>}
          {canDelete && <RowMenu><Form action={deleteEmployeeAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
        </div>{emp.state === "left" && <span className="badge" title={emp.departure_note ?? undefined}>{t("Left")}{emp.left_on ? ` ${emp.left_on}` : ""}{emp.departure_reason_name ? ` · ${emp.departure_reason_name}` : ""}</span>}</div>
      </ControlPanel>
      <StatButtons always stats={[{ label: t("Documents"), count: docs, href: "#documents" }, { label: t("Direct reports"), count: emp.reports, href: `/hr?s=${encodeURIComponent(`manager:${emp.name}`)}` }, { label: t("Skills"), count: mySkills.length, href: "#skills" }, { label: t("Time off"), count: recent.total, href: "/hr/leave" }, ...appStats, ...(bal.filter((b) => b.needs_allocation).map((b) => ({ label: b.type_name, count: b.remaining, href: "/hr/leave" })))]} />
      <div className="rec">
        <div>
          <ProfileShell
            action={saveEmployeeAction} canEdit={canEdit} initialPhoto={emp.photo} name={emp.name} submit={t("Save")}
            tabs={[{ key: "work", label: t("Work") }, { key: "resume", label: t("Resume") }, ...(priv ? [{ key: "personal", label: t("Personal") }] : []), { key: "settings", label: t("Settings") }]}
            header={<><input type="hidden" name="id" value={emp.id} /><ProfileHeader employee={emp} /></>}
            after={<ResumePanel employeeId={emp.id} canEdit={canEdit} resume={resume ?? []} mySkills={mySkills} allSkills={allSkills} />}
          >
            <ProfilePanels employee={emp} priv={priv} departments={departments} jobs={jobs} people={people.rows.map((p) => ({ id: p.id, name: p.name }))} accounts={accounts} locations={locations} types={types} ancestors={ancestors} reports={reports.map((r) => ({ id: r.id, name: r.name, job_title: r.job_title, job_name: r.job_name, photo: r.photo }))} />
          </ProfileShell>
          {recent.rows.length > 0 && (
            <>
              <h2>{t("Time off")}</h2>
              <div className="scroll"><table className="data"><tbody>{recent.rows.map((l) => <tr key={l.id}><td>{l.number}</td><td>{l.type_name}</td><td>{l.date_from}{l.date_to !== l.date_from ? ` → ${l.date_to}` : ""}</td><td className="num" style={{ textAlign: "right" }}>{l.days}</td><td>{t(l.state === "requested" ? "Waiting" : l.state === "approved" ? "Approved" : l.state === "refused" ? "Refused" : "Cancelled")}</td></tr>)}</tbody></table></div>
            </>
          )}
          {canEdit && <Attachments session={s} entity="hr.employee" recordId={id} title="Documents" />}
        </div>
        {canEdit ? <Chatter session={s} entity="hr.employee" recordId={id} /> : <div />}
      </div>
    </main>
  );
}
