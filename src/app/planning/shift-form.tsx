import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import type { Role, SlotRow } from "@modules/planning/service";
import { createSlotAction, updateSlotAction } from "./actions";

/** Times on the schedule are UTC: the inputs show and send them as such. */
const local = (iso: string) => new Date(iso).toISOString().slice(0, 16);

/** A shift: who, role, when, note, whether the person may give it back; a new one can repeat every N days or weeks up to a last day. */
export async function ShiftForm({ slot, employees, roles, day }: { slot?: SlotRow; employees: { id: string; name: string }[]; roles: Role[]; day: string }) {
  const t = await getT();
  const x = slot;
  return (
    <Form key={x?.updated_at} action={x ? updateSlotAction : createSlotAction} submit={x ? t("Save") : t("Add shift")}>
      {x && <input type="hidden" name="id" value={x.id} />}
      <div className="form-2">
        <label>{t("Who")}<select name="employeeId" defaultValue={x?.employee_id ?? ""}><option value="">{t("Nobody (open shift)")}</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        <label>{t("Role")}<select name="roleId" defaultValue={x?.role_id ?? ""}><option value="" />{roles.filter((r) => r.is_active || r.id === x?.role_id).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      </div>
      <div className="form-2">
        <label>{t("Starts")}<input type="datetime-local" name="startsAt" required defaultValue={x ? local(x.starts_at) : `${day}T09:00`} /></label>
        <label>{t("Ends")}<input type="datetime-local" name="endsAt" required defaultValue={x ? local(x.ends_at) : `${day}T17:00`} /></label>
      </div>
      <label>{t("Note")}<input name="note" maxLength={300} defaultValue={x?.note ?? ""} /></label>
      <label className="inline"><input type="checkbox" name="allowRelease" defaultChecked={x?.allow_release} /> {t("The person may give this shift back before it starts")}</label>
      {!x && (
        <details className="pf-more">
          <summary>{t("Repeat")}</summary>
          <label className="inline"><input type="checkbox" name="repeat" /> {t("Repeat this shift")}</label>
          <div className="form-2">
            <label>{t("Every")}<span className="inline-row"><input name="every" type="number" min={1} max={12} defaultValue={1} style={{ width: 72 }} /><select name="unit" defaultValue="week"><option value="week">{t("weeks")}</option><option value="day">{t("days")}</option></select></span></label>
            <label>{t("Until")}<input name="until" type="date" /></label>
          </div>
          <p className="muted small">{t("Repeats that clash with another shift or time off are skipped.")}</p>
        </details>
      )}
    </Form>
  );
}
