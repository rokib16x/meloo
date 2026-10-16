import { notFound } from "next/navigation";
import { balances, getEmployee, getPrivate, listDepartments, listEmployees, listJobs, listLeave } from "@modules/hr/service";
import { addResumeLineAction, removeResumeLineAction, setEmployeeSkillAction } from "../../actions";
import { employeeSkills, listResume, listSkills } from "@modules/hr/skills";
import { requireSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { Chatter } from "../../../ui/kit/chatter";
import { StatButtons } from "../../../ui/kit/stat-buttons";
import { Attachments } from "../../../ui/attachments";
import { EmployeeForm } from "../../employee-form";
import { deleteEmployeeAction, employeeStateAction, savePrivateAction, saveEmployeeAction } from "../../actions";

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
  const [mySkills, allSkills, resume] = await Promise.all([employeeSkills(s, id).catch(() => []), listSkills(s).catch(() => []), listResume(s, id).catch(() => null)]);
  const accounts = canEdit ? await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT u.id, u.name FROM app_user u WHERE u.is_active AND (NOT EXISTS (SELECT 1 FROM hr_employee e WHERE e.user_id = u.id) OR u.id = $1) ORDER BY u.name", [emp.user_id])).rows as { id: string; name: string }[]) : [];
  const idField = <input type="hidden" name="id" value={emp.id} />;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("People"), href: "/hr" }, { label: emp.name }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canEdit && <Form action={employeeStateAction} submit={emp.state === "active" ? t("Mark as left") : t("Mark as working here")} className="">{idField}<input type="hidden" name="state" value={emp.state === "active" ? "left" : "active"} /></Form>}
          {canDelete && <Form action={deleteEmployeeAction} submit={t("Delete")} className="">{idField}</Form>}
        </div>{emp.state === "left" && <span className="badge">{t("Left")}{emp.left_on ? ` ${emp.left_on}` : ""}</span>}</div>
      </ControlPanel>
      <StatButtons always stats={[{ label: t("Direct reports"), count: emp.reports, href: `/hr?f=state%3Aactive` }, ...(bal.filter((b) => b.needs_allocation).map((b) => ({ label: b.type_name, count: b.remaining, href: "/hr/leave" })))]} />
      <p className="lead">{emp.number}{emp.job_name ? ` · ${emp.job_name}` : ""}{emp.department_name ? ` · ${emp.department_name}` : ""}{emp.manager_name ? ` · ${t("reports to {name}", { name: emp.manager_name })}` : ""}</p>
      <div className="rec">
        <div>
          {canEdit ? <div className="card"><EmployeeForm action={saveEmployeeAction} employee={emp} departments={departments} jobs={jobs} people={people.rows.map((p) => ({ id: p.id, name: p.name }))} accounts={accounts} submit={t("Save")} /></div> : (
            <div className="card"><dl className="facts"><div><dt>{t("Work email")}</dt><dd>{emp.work_email ?? "—"}</dd></div><div><dt>{t("Work phone")}</dt><dd>{emp.work_phone ?? "—"}</dd></div><div><dt>{t("Hire date")}</dt><dd>{emp.hire_date ?? "—"}</dd></div></dl></div>
          )}
          <h2>{t("Skills")}</h2>
          <div className="card">
            <div className="chips" style={{ marginBottom: 8 }}>{mySkills.map((k) => <span className="chip" key={k.skill_id}>{k.name} {"★".repeat(k.level)}{"☆".repeat(5 - k.level)}</span>)}{mySkills.length === 0 && <span className="muted">{t("No skills recorded.")}</span>}</div>
            {canEdit && allSkills.length > 0 && (
              <Form action={setEmployeeSkillAction} submit={t("Save")} className="inline-row">
                <input type="hidden" name="employeeId" value={emp.id} />
                <select name="skillId" required aria-label={t("Skill")}><option value="" />{allSkills.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select>
                <select name="level" defaultValue="3" aria-label={t("Level")}><option value="1">1 ★</option><option value="2">2 ★★</option><option value="3">3 ★★★</option><option value="4">4 ★★★★</option><option value="5">5 ★★★★★</option><option value="0">{t("Remove this skill")}</option></select>
              </Form>
            )}
          </div>
          {resume && (
            <>
              <h2>{t("Resume")}</h2>
              <div className="card">
                {(["experience", "education", "certificate"] as const).map((kind) => {
                  const rows = resume.filter((r) => r.kind === kind);
                  return rows.length > 0 && (
                    <div key={kind} style={{ marginBottom: 8 }}>
                      <b>{{ experience: t("Experience"), education: t("Education"), certificate: t("Certificates") }[kind]}</b>
                      <ul className="plain">{rows.map((r) => (
                        <li key={r.id}>{r.title}{r.organisation ? ` · ${r.organisation}` : ""}{r.date_from || r.date_to ? <span className="muted"> · {r.date_from?.slice(0, 7) ?? "…"} – {r.date_to?.slice(0, 7) ?? t("now")}</span> : null}{r.description ? <div className="muted">{r.description}</div> : null}
                          {canEdit && <form action={removeResumeLineAction} style={{ display: "inline" }}><input type="hidden" name="id" value={r.id} /><button className="btn ghost small" aria-label={t("Remove")} title={t("Remove")}>×</button></form>}</li>
                      ))}</ul>
                    </div>
                  );
                })}
                {resume.length === 0 && <p className="muted">{t("Nothing on the resume yet.")}</p>}
                {canEdit && (
                  <details><summary>{t("Add to the resume")}</summary>
                    <Form action={addResumeLineAction} submit={t("Add")}>
                      <input type="hidden" name="employeeId" value={emp.id} />
                      <label>{t("Kind")}<select name="kind"><option value="experience">{t("Experience")}</option><option value="education">{t("Education")}</option><option value="certificate">{t("Certificates")}</option></select></label>
                      <label>{t("Title")}<input name="title" required maxLength={160} /></label>
                      <label>{t("Where")}<input name="organisation" maxLength={160} /></label>
                      <label>{t("From")}<input type="date" name="dateFrom" /></label>
                      <label>{t("To")}<input type="date" name="dateTo" /></label>
                      <label>{t("Notes")}<textarea name="description" rows={2} maxLength={1000} /></label>
                    </Form>
                  </details>
                )}
              </div>
            </>
          )}
          {priv && (
            <>
              <h2>{t("Private details")}</h2>
              <p className="muted">{t("Only this person and HR can see this.")}</p>
              <div className="card"><Form action={savePrivateAction} submit={t("Save")}>
                <input type="hidden" name="id" value={emp.id} />
                <label>{t("Birthday")}<input name="birthday" type="date" defaultValue={priv.birthday ?? ""} /></label>
                <label>{t("Personal email")}<input name="privateEmail" defaultValue={priv.private_email ?? ""} /></label>
                <label>{t("Personal phone")}<input name="privatePhone" defaultValue={priv.private_phone ?? ""} /></label>
                <label>{t("Address")}<input name="address" defaultValue={priv.address ?? ""} /></label>
                <label>{t("National ID")}<input name="nationalId" defaultValue={priv.national_id ?? ""} /></label>
                <label>{t("Bank account")}<input name="bankAccount" defaultValue={priv.bank_account ?? ""} /></label>
                <label>{t("Emergency contact")}<input name="emergencyName" defaultValue={priv.emergency_name ?? ""} /></label>
                <label>{t("Emergency phone")}<input name="emergencyPhone" defaultValue={priv.emergency_phone ?? ""} /></label>
              </Form></div>
            </>
          )}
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
