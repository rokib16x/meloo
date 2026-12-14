import { listRoles, listTemplates } from "@modules/planning/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deleteRoleAction, deleteTemplateAction, saveRoleAction, saveTemplateAction } from "../actions";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";
import { LEAVE_COLORS, leaveColor } from "../../hr/leave/colors";

export const dynamic = "force-dynamic";

export default async function PlanningSetup() {
  const s = await requireSession();
  const t = await getT();
  const [roles, canEdit, templates] = await orNotFound(Promise.all([listRoles(s, true), userCan(s, "planning.role", "write"), listTemplates(s, true)]));
  return (
    <main style={{ maxWidth: 640 }}>
      <ControlPanel crumbs={[{ label: t("Planning"), href: "/planning" }, { label: t("Setup") }]} />
      <h2>{t("Roles on a shift")}</h2>
      <ul className="plain">{roles.map((r) => (
        <li key={r.id}>{canEdit ? <Form action={saveRoleAction} submit={t("Save")} className="inline-row"><input type="hidden" name="id" value={r.id} /><input name="name" defaultValue={r.name} required /><span className="swatch" style={{ background: r.color == null ? "var(--n-400)" : leaveColor(r.color) }} aria-hidden="true" /><select name="color" defaultValue={r.color ?? ""} aria-label={t("Colour")}><option value="">{t("No colour")}</option>{LEAVE_COLORS.map((_, i) => <option key={i} value={i}>{t("Colour {n}", { n: i + 1 })}</option>)}</select><label className="inline"><input type="checkbox" name="isActive" defaultChecked={r.is_active} /> {t("In use")}</label></Form> : r.name}
          {canEdit && <RowMenu><Form action={deleteRoleAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={r.id} /></Form></RowMenu>}</li>
      ))}</ul>
      {canEdit && <AddDialog title={t("Add a role")} trigger={t("Add a role")} where="inline"><Form action={saveRoleAction} submit={t("Add a role")}><label>{t("Name")}<input name="name" required /></label><label>{t("Colour")}<select name="color" defaultValue=""><option value="">{t("No colour")}</option>{LEAVE_COLORS.map((_, i) => <option key={i} value={i}>{t("Colour {n}", { n: i + 1 })}</option>)}</select></label></Form></AddDialog>}
      <h2 id="templates">{t("Shift templates")}</h2>
      <p className="muted">{t("A template is a start and end time (and a role). Apply it to a person over some days from the schedule's menu. An end earlier than the start means the shift finishes the next day.")}</p>
      {templates.map((x) => (
        <div className="card" key={x.id} style={{ marginBottom: 8 }}>
          {canEdit ? (
            <>
              <Form action={saveTemplateAction} submit={t("Save")} className="inline-row">
                <input type="hidden" name="id" value={x.id} />
                <input name="name" defaultValue={x.name} required maxLength={60} aria-label={t("Name")} />
                <select name="roleId" defaultValue={x.role_id ?? ""} aria-label={t("Role")}><option value="" />{roles.filter((r) => r.is_active).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
                <input type="time" name="startTime" defaultValue={x.start_time} required aria-label={t("Starts")} /> – <input type="time" name="endTime" defaultValue={x.end_time} required aria-label={t("Ends")} />
                <label className="inline"><input type="checkbox" name="isActive" defaultChecked={x.is_active} /> {t("In use")}</label>
              </Form>
              <RowMenu><Form action={deleteTemplateAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={x.id} /></Form></RowMenu>
            </>
          ) : <p>{x.name}: {x.start_time}–{x.end_time}</p>}
        </div>
      ))}
      {canEdit && <AddDialog title={t("Add a template")} trigger={t("Add a template")} where="inline"><Form action={saveTemplateAction} submit={t("Add a template")}>
        <label>{t("Name")}<input name="name" required maxLength={60} placeholder={t("Morning")} /></label>
        <label>{t("Role")}<select name="roleId"><option value="" />{roles.filter((r) => r.is_active).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <label>{t("Starts")}<input type="time" name="startTime" required defaultValue="08:00" /></label>
        <label>{t("Ends")}<input type="time" name="endTime" required defaultValue="16:00" /></label>
        <label>{t("Note")}<input name="note" maxLength={300} /></label>
      </Form></AddDialog>}
    </main>
  );
}
