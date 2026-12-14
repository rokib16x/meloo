import { listDepartments, listMandatoryDays, type MandatoryDay } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../../ui/can";
import { Form } from "../../../ui/form";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { AddDialog, EditDialog, RowMenu } from "@/app/ui/kit/dialogs";
import { deleteMandatoryDayAction, saveMandatoryDayAction } from "../../actions";
import { LEAVE_COLORS } from "../../leave/colors";

export const dynamic = "force-dynamic";

/** Days nobody may take off (a stock count, a launch), for everyone or one department and the departments under it. */
export default async function MandatoryDays() {
  const s = await requireSession();
  const t = await getT();
  const [days, departments, canEdit] = await orNotFound(Promise.all([listMandatoryDays(s), listDepartments(s), userCan(s, "hr.mandatory_day", "create")]));
  const fields = (d?: MandatoryDay) => (
    <>
      {d && <input type="hidden" name="id" value={d.id} />}
      <label>{t("Name")}<input name="name" required defaultValue={d?.name ?? ""} placeholder={t("e.g. Year-end stock count")} /></label>
      <label>{t("First day")}<input name="dateFrom" type="date" required defaultValue={d?.date_from ?? ""} /></label>
      <label>{t("Last day")}<input name="dateTo" type="date" defaultValue={d?.date_to ?? ""} /></label>
      <label>{t("Who it applies to")}<select name="departmentId" defaultValue={d?.department_id ?? ""}><option value="">{t("Everyone")}</option>{departments.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}</select></label>
      <fieldset className="swatches" aria-label={t("Colour")}>{LEAVE_COLORS.map((c, i) => <label key={i} className="swatch" style={{ background: c }}><input type="radio" name="color" value={i} defaultChecked={(d?.color ?? 4) === i} aria-label={t("Colour {n}", { n: i + 1 })} /><span /></label>)}</fieldset>
    </>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Configuration") }, { label: t("Mandatory days") }]}
        actions={canEdit && <AddDialog title={t("New mandatory day")} trigger={t("New")}><Form action={saveMandatoryDayAction} submit={t("Add")}>{fields()}</Form></AddDialog>} />
      <p className="lead">{t("On a mandatory day nobody can ask for time off. HR can still enter time off for someone when it must be.")}</p>
      {days.length === 0 ? (
        <div className="empty-teach"><h3>{t("No mandatory days")}</h3><p className="muted">{t("Add days when everyone, or one department, has to be at work.")}</p></div>
      ) : (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Name")}</th><th>{t("First day")}</th><th>{t("Last day")}</th><th>{t("Who it applies to")}</th>{canEdit && <th />}</tr></thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.id}>
                <td><span className="app-row"><i className="lcdot" style={{ background: LEAVE_COLORS[d.color % LEAVE_COLORS.length] }} /><b>{d.name}</b></span></td>
                <td>{d.date_from}</td><td>{d.date_to}</td><td>{d.department_name ?? t("Everyone")}</td>
                {canEdit && (
                  <td className="cfg-actions"><RowMenu>
                    <EditDialog title={t("Edit")} label={t("Edit")}><Form action={saveMandatoryDayAction} submit={t("Save")}>{fields(d)}</Form></EditDialog>
                    <Form action={deleteMandatoryDayAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={d.id} /></Form>
                  </RowMenu></td>
                )}
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </main>
  );
}
