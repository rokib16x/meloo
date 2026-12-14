import { listSkills, peopleWithSkill } from "@modules/hr/skills";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deleteSkillAction, saveSkillAction } from "../actions";
import { AddDialog, EditDialog, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

/** The company's skills, who has each (best first), and, for HR, where to add or switch them off. */
export default async function SkillsPage({ searchParams }: { searchParams: Promise<{ skill?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const [skills, canEdit] = await orNotFound(Promise.all([listSkills(s, true), userCan(s, "hr.skill", "write")]));
  const chosen = skills.find((k) => k.id === sp.skill);
  const people = chosen ? await peopleWithSkill(s, chosen.id).catch(() => []) : [];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("People"), href: "/hr" }, { label: t("Skills") }]} />
      <div className="grid">
        <div>
          <ul className="plain">{skills.map((k) => (
            <li key={k.id}>
              <a href={`/hr/skills?skill=${k.id}`} className={chosen?.id === k.id ? "on" : ""}>{k.name}</a> <span className="muted">{t("{n} people", { n: k.people })}</span>{!k.is_active && <span className="badge"> {t("off")}</span>}
              {canEdit && (
                <RowMenu>
                  <EditDialog title={t("Change")} label={t("Edit")}>
                    <Form action={saveSkillAction} submit={t("Save")} className="inline-row"><input type="hidden" name="id" value={k.id} /><input name="name" defaultValue={k.name} required maxLength={60} /><label className="inline"><input type="checkbox" name="isActive" defaultChecked={k.is_active} /> {t("In use")}</label></Form>
                  </EditDialog>
                  {k.people === 0 && (<Form action={deleteSkillAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={k.id} /></Form>)}
                </RowMenu>
              )}
            </li>
          ))}</ul>
          {skills.length === 0 && <p className="muted">{t("No skills yet.")}</p>}
          {canEdit && <AddDialog title={t("Add a skill")} trigger={t("New")} where="top"><Form action={saveSkillAction} submit={t("Add a skill")}><label>{t("Name")}<input name="name" required maxLength={60} /></label></Form></AddDialog>}
        </div>
        <div>
          {chosen ? (
            <>
              <h2>{chosen.name}</h2>
              <table className="data"><tbody>{people.map((p) => <tr key={p.employee_id}><td><a href={`/hr/employees/${p.employee_id}`}>{p.name}</a></td><td className="muted">{p.job_name ?? ""}</td><td>{"★".repeat(p.level)}{"☆".repeat(5 - p.level)}</td></tr>)}
                {people.length === 0 && <tr><td className="muted">{t("Nobody has this skill yet.")}</td></tr>}</tbody></table>
            </>
          ) : <p className="muted">{t("Pick a skill to see who has it.")}</p>}
        </div>
      </div>
    </main>
  );
}
