import { listRoles } from "@modules/planning/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deleteRoleAction, saveRoleAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function PlanningSetup() {
  const s = await requireSession();
  const t = await getT();
  const [roles, canEdit] = await orNotFound(Promise.all([listRoles(s, true), userCan(s, "planning.role", "write")]));
  return (
    <main style={{ maxWidth: 640 }}>
      <ControlPanel crumbs={[{ label: t("Planning"), href: "/planning" }, { label: t("Setup") }]} />
      <h2>{t("Roles on a shift")}</h2>
      <ul className="plain">{roles.map((r) => (
        <li key={r.id}>{canEdit ? <Form action={saveRoleAction} submit={t("Save")} className="inline-row"><input type="hidden" name="id" value={r.id} /><input name="name" defaultValue={r.name} required /><label className="inline"><input type="checkbox" name="isActive" defaultChecked={r.is_active} /> {t("In use")}</label></Form> : r.name}
          {canEdit && <Form action={deleteRoleAction} submit={t("Delete")} className=""><input type="hidden" name="id" value={r.id} /></Form>}</li>
      ))}</ul>
      {canEdit && <div className="card"><Form action={saveRoleAction} submit={t("Add a role")}><label>{t("Name")}<input name="name" required /></label></Form></div>}
    </main>
  );
}
