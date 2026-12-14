import { getT } from "@/i18n/server";
import type { EmployeeSkill, ResumeLine, Skill } from "@modules/hr/skills";
import { Form } from "../ui/form";
import { addResumeLineAction, removeResumeLineAction, removeSkillAction, setEmployeeSkillAction } from "./actions";

const range = (a: string | null, b: string | null, now: string) => `${a ?? "…"} – ${b ?? now}`;
const Trash = () => <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>;

/** The Resume tab: a timeline of experience, education and certificates on the left, skills with level bars on the right. */
export async function ResumePanel({ employeeId, canEdit, resume, mySkills, allSkills }: { employeeId: string; canEdit: boolean; resume: ResumeLine[]; mySkills: EmployeeSkill[]; allSkills: Skill[] }) {
  const t = await getT();
  const kinds = [{ key: "experience", label: t("Experience") }, { key: "education", label: t("Education") }, { key: "certificate", label: t("Certificates") }] as const;
  const levels = [t("Beginner"), t("Elementary"), t("Intermediate"), t("Advanced"), t("Expert")];
  const free = allSkills.filter((k) => !mySkills.some((m) => m.skill_id === k.id));
  return (
    <section data-panel="resume" className="panel">
      <div className="panel-cols resume-cols">
        <div>
          <h3 className="panel-h">{t("Resume")}</h3>
          {kinds.map((k) => {
            const rows = resume.filter((r) => r.kind === k.key);
            return (
              <div key={k.key} className="resume-block">
                <div className="resume-head"><b>{k.label}</b>
                  {canEdit && (
                    <details className="addpop"><summary className="btn ghost small">{t("Add")}</summary>
                      <div className="addpop-body">
                        <Form action={addResumeLineAction} submit={t("Add")}>
                          <input type="hidden" name="employeeId" value={employeeId} />
                          <input type="hidden" name="kind" value={k.key} />
                          <label>{t("Title")}<input name="title" required maxLength={160} /></label>
                          <label>{t("Where")}<input name="organisation" maxLength={160} /></label>
                          <label>{t("From")}<input type="date" name="dateFrom" /></label>
                          <label>{t("To")}<input type="date" name="dateTo" /></label>
                          <label>{t("Notes")}<textarea name="description" rows={2} maxLength={1000} /></label>
                        </Form>
                      </div>
                    </details>
                  )}
                </div>
                {rows.length === 0 ? <p className="muted resume-empty">{t("Nothing here yet.")}</p> : (
                  <ul className="timeline-r">
                    {rows.map((r) => (
                      <li key={r.id}>
                        <span className="tl-dot" />
                        <div>
                          {(r.date_from || r.date_to) && <small className="muted">{range(r.date_from?.slice(0, 10) ?? null, r.date_to?.slice(0, 10) ?? null, t("now"))}</small>}
                          <b>{r.title}</b>
                          {r.organisation && <span className="muted">{r.organisation}</span>}
                          {r.description && <span className="muted">{r.description}</span>}
                        </div>
                        {canEdit && <form action={removeResumeLineAction}><input type="hidden" name="id" value={r.id} /><button className="icon-btn" aria-label={t("Remove")} title={t("Remove")}><Trash /></button></form>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
        <div>
          <h3 className="panel-h">{t("Skills")}</h3>
          <div className="resume-block">
            {mySkills.length === 0 && <p className="muted resume-empty">{t("No skills yet.")}</p>}
            <ul className="skill-rows">
              {mySkills.map((k) => (
                <li key={k.skill_id}>
                  <span className="skill-name">{k.name}</span>
                  <span className="muted skill-level">{levels[k.level - 1]}</span>
                  <span className="skill-bar" title={`${k.level * 20}%`}><i style={{ width: `${k.level * 20}%` }} /></span>
                  <span className="skill-pct">{k.level * 20} %</span>
                  {canEdit && <form action={removeSkillAction}><input type="hidden" name="employeeId" value={employeeId} /><input type="hidden" name="skillId" value={k.skill_id} /><button className="icon-btn" aria-label={t("Remove")} title={t("Remove")}><Trash /></button></form>}
                </li>
              ))}
            </ul>
            {canEdit && free.length > 0 && (
              <details className="addpop"><summary className="btn ghost small">{t("Add a skill")}</summary>
                <div className="addpop-body">
                  <Form action={setEmployeeSkillAction} submit={t("Add")}>
                    <input type="hidden" name="employeeId" value={employeeId} />
                    <label>{t("Skill")}<select name="skillId" required><option value="" />{free.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
                    <label>{t("Level")}<select name="level" defaultValue="3">{levels.map((l, i) => <option key={l} value={i + 1}>{l} · {(i + 1) * 20}%</option>)}</select></label>
                  </Form>
                </div>
              </details>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
