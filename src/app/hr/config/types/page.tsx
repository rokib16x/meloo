import { employeeTypes } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../../ui/can";
import { deleteEmployeeTypeAction, saveEmployeeTypeAction } from "../../actions";
import { ConfigList } from "../config-list";

export const dynamic = "force-dynamic";

export default async function EmployeeTypes() {
  const s = await requireSession();
  const t = await getT();
  const [rows, canEdit] = await orNotFound(Promise.all([employeeTypes.list(s), userCan(s, "hr.employee_type", "create")]));
  const field = (name = "") => <label>{t("Name")}<input name="name" required defaultValue={name} /></label>;
  return (
    <ConfigList
      title={t("Employee types")} hint={t("Employee, contractor, intern: how a person works with you.")} columns={[t("Name")]} canEdit={canEdit}
      rows={rows.map((r) => ({ id: r.id, cells: [<b key="n">{r.name}</b>], editFields: field(r.name), people: r.people }))}
      saveAction={saveEmployeeTypeAction} deleteAction={deleteEmployeeTypeAction} addFields={field()} addLabel={t("Add a type")}
    />
  );
}
