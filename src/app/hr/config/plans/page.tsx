import { listPlans, planAssignees, type Plan, type PlanStep } from "@modules/hr/plans";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../../ui/can";
import { Form } from "../../../ui/form";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { AddDialog, EditDialog, RowMenu } from "@/app/ui/kit/dialogs";
import { deletePlanAction, deletePlanStepAction, savePlanAction, savePlanStepAction } from "../../actions";

export const dynamic = "force-dynamic";

/** Onboarding and offboarding plans: lists of steps HR launches on employees, each step becoming a planned activity. */
export default async function Plans() {
  const s = await requireSession();
  const t = await getT();
  const [plans, users, canEdit] = await orNotFound(Promise.all([listPlans(s), planAssignees(s), userCan(s, "hr.plan", "write")]));
  const KIND: Record<Plan["kind"], string> = { onboarding: t("Onboarding"), offboarding: t("Offboarding"), other: t("Other") };
  const ACT: Record<string, string> = { todo: t("To do"), call: t("Call"), email: t("Email"), meeting: t("Meeting"), upload: t("Upload a document") };
  const WHO: Record<PlanStep["responsible"], string> = { employee: t("The employee"), manager: t("Their manager"), launcher: t("Whoever launches the plan"), user: t("A named person") };
  const planFields = (p?: Plan) => (
    <>
      {p && <input type="hidden" name="id" value={p.id} />}
      <label>{t("Name")}<input name="name" required defaultValue={p?.name ?? ""} /></label>
      <label>{t("Kind")}<select name="kind" defaultValue={p?.kind ?? "onboarding"}>{(Object.keys(KIND) as Plan["kind"][]).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</select></label>
      {p && <label className="check"><input type="checkbox" name="isActive" defaultChecked={p.is_active} />{t("Can be launched")}</label>}
    </>
  );
  const stepFields = (planId: string, st?: PlanStep) => (
    <>
      <input type="hidden" name="planId" value={planId} />
      {st && <input type="hidden" name="id" value={st.id} />}
      <label>{t("What needs doing")}<input name="summary" required defaultValue={st?.summary ?? ""} /></label>
      <label>{t("Kind of activity")}<select name="kind" defaultValue={st?.kind ?? "todo"}>{Object.entries(ACT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>{t("Who does it")}<select name="responsible" defaultValue={st?.responsible ?? "launcher"}>{(Object.keys(WHO) as PlanStep["responsible"][]).map((k) => <option key={k} value={k}>{WHO[k]}</option>)}</select></label>
      <label>{t("Named person (when chosen above)")}<select name="userId" defaultValue={st?.user_id ?? ""}><option value="">—</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
      <label>{t("Due, in days after launching (negative for before)")}<input name="dueDays" type="number" min="-365" max="365" defaultValue={st?.due_days ?? 0} /></label>
    </>
  );
  const due = (n: number) => (n === 0 ? t("On the day") : n === 1 ? t("1 day after") : n === -1 ? t("1 day before") : n > 0 ? t("{n} days after", { n }) : t("{n} days before", { n: -n }));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Configuration") }, { label: t("Onboarding and offboarding") }]} />
      <p className="lead">{t("A plan is a list of steps. Launch it on employees from the directory or an employee's record, and each step becomes a planned activity for the right person.")}</p>
      {plans.length === 0 && (
        <div className="empty-teach">
          <h3>{t("No plans yet")}</h3>
          <p className="muted">{t("Make an onboarding plan so every new person gets the same welcome.")}</p>
        </div>
      )}
      {plans.map((p) => (
        <section key={p.id} className="card plan-card">
          <header className="plan-head">
            <h3>{p.name} {p.name !== KIND[p.kind] && <span className="badge">{KIND[p.kind]}</span>}{!p.is_active && <span className="badge" style={{ marginLeft: 6 }}>{t("Switched off")}</span>}</h3>
            {canEdit && (
              <RowMenu>
                <EditDialog title={t("Edit plan")} label={t("Edit")}><Form action={savePlanAction} submit={t("Save")}>{planFields(p)}</Form></EditDialog>
                <Form action={deletePlanAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this plan? Activities already planned stay.")}><input type="hidden" name="id" value={p.id} /></Form>
              </RowMenu>
            )}
          </header>
          <table className="data">
            <thead><tr><th>{t("Step")}</th><th>{t("Activity")}</th><th>{t("Who does it")}</th><th>{t("Due")}</th>{canEdit && <th />}</tr></thead>
            <tbody>
              {p.steps.length === 0 && <tr><td colSpan={5} className="muted">{t("No steps yet. A plan needs at least one before it can be launched.")}</td></tr>}
              {p.steps.map((st) => (
                <tr key={st.id}>
                  <td>{st.summary}</td>
                  <td>{ACT[st.kind] ?? st.kind}</td>
                  <td>{st.responsible === "user" ? st.user_name : WHO[st.responsible]}</td>
                  <td>{due(st.due_days)}</td>
                  {canEdit && (
                    <td className="cfg-actions">
                      <RowMenu>
                        <EditDialog title={t("Edit step")} label={t("Edit")}><Form action={savePlanStepAction} submit={t("Save")}>{stepFields(p.id, st)}</Form></EditDialog>
                        <Form action={deletePlanStepAction} submit={t("Delete")} className="danger" tone="ghost"><input type="hidden" name="id" value={st.id} /></Form>
                      </RowMenu>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {canEdit && <AddDialog title={t("Add a step")} trigger={t("Add a step")} where="inline"><Form action={savePlanStepAction} submit={t("Add")}>{stepFields(p.id)}</Form></AddDialog>}
        </section>
      ))}
      {canEdit && <AddDialog title={t("New plan")} trigger={t("New")}><Form action={savePlanAction} submit={t("Create")}>{planFields()}</Form></AddDialog>}
    </main>
  );
}
