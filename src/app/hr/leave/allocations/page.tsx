import { listAllocations, listEmployees, listLeaveTypes } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { orNotFound, userCan } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { AddDialog, DeleteForm, RowMenu } from "@/app/ui/kit/dialogs";
import { createAllocationAction, deleteAllocationAction } from "../../actions";
import { leaveColor } from "../colors";

export const dynamic = "force-dynamic";

/** Days given to people for kinds of leave that are limited (annual leave): HR sees everyone's, a person sees their own. */
export default async function Allocations() {
  const s = await requireSession();
  const t = await getT();
  const [rows, types, canAdd] = await orNotFound(Promise.all([listAllocations(s), listLeaveTypes(s), userCan(s, "hr.allocation", "create")]));
  const employees = canAdd ? (await listEmployees(s, { state: "active", pageSize: 200 })).rows : [];
  const year = new Date().getUTCFullYear();
  const today = new Date().toISOString().slice(0, 10);
  const add = canAdd && (
    <AddDialog title={t("Allocate days")} trigger={t("New")}>
      <Form action={createAllocationAction} submit={t("Allocate days")}>
        <label>{t("Employee")}<select name="employeeId">{employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        <label>{t("Kind")}<select name="typeId">{types.filter((x) => x.needs_allocation).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>{t("Days")}<input name="days" inputMode="decimal" required placeholder="20" /></label>
        <label>{t("Valid from")}<input name="validFrom" type="date" defaultValue={`${year}-01-01`} required /></label>
        <label>{t("Valid until")}<input name="validTo" type="date" defaultValue={`${year}-12-31`} /></label>
        <label>{t("Reasons")}<input name="note" /></label>
      </Form>
    </AddDialog>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Time off"), href: "/hr/leave" }, { label: t("Allocations") }]} actions={add} />
      {rows.length === 0 ? (
        <div className="empty-teach">
          <h3>{t("No allocations yet")}</h3>
          <p className="muted">{t("An allocation gives someone a number of days of a limited kind of leave, such as 20 days of annual leave for the year. Requests can't go beyond it.")}</p>
        </div>
      ) : (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Employee")}</th><th>{t("Kind")}</th><th className="num">{t("Days")}</th><th>{t("Valid from")}</th><th>{t("Valid until")}</th><th>{t("Reasons")}</th><th>{t("Status")}</th>{canAdd && <th />}</tr></thead>
          <tbody>
            {rows.map((a) => {
              const types0 = types.find((x) => x.id === a.type_id);
              const current = a.valid_from <= today && (!a.valid_to || a.valid_to >= today);
              return (
                <tr key={a.id}>
                  <td>{a.employee_name}</td>
                  <td><span className="app-row"><i className="lcdot" style={{ background: leaveColor(types0?.color) }} />{a.type_name}</span></td>
                  <td className="num">{a.days}</td>
                  <td>{a.valid_from}</td>
                  <td>{a.valid_to ?? t("No end")}</td>
                  <td>{a.note ?? ""}</td>
                  <td><span className={`badge ${current ? "ok" : ""}`}>{current ? t("Currently valid") : a.valid_from > today ? t("Not started") : t("Ended")}</span></td>
                  {canAdd && <td><RowMenu><DeleteForm action={deleteAllocationAction} label={t("Remove")} confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={a.id} /></DeleteForm></RowMenu></td>}
                </tr>
              );
            })}
          </tbody>
        </table></div>
      )}
    </main>
  );
}
