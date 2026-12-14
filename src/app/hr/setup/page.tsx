import { listAccrualPlans } from "@modules/hr/accrual";
import { getWeekend, listHolidays, listLeaveTypes } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { LEAVE_COLORS } from "../leave/colors";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { addHolidayAction, deleteAccrualPlanAction, deleteHolidayFormAction, runAccrualsAction, saveAccrualPlanAction, saveLeaveTypeAction, weekendAction } from "../actions";
import { AddDialog, EditDialog, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

/** Time off setup: the kinds of leave, the plans that build leave up, the weekend and the company holidays. Departments and job positions have their own pages. */
export default async function HrSetup() {
  const s = await requireSession();
  const t = await getT();
  const [types, holidays, weekend, canEdit, plans] = await orNotFound(Promise.all([listLeaveTypes(s, true), listHolidays(s), getWeekend(s), userCan(s, "hr.leave_type", "create"), listAccrualPlans(s).catch(() => [])]));
  const days = [[0, t("Sunday")], [1, t("Monday")], [2, t("Tuesday")], [3, t("Wednesday")], [4, t("Thursday")], [5, t("Friday")], [6, t("Saturday")]] as const;
  const yes = (b: boolean) => (b ? t("Yes") : t("No"));
  const active = types.filter((x) => x.is_active);

  const typeFields = (x?: (typeof types)[number]) => (
    <>
      <label>{t("Name")}<input name="name" required defaultValue={x?.name ?? ""} /></label>
      <label className="inline"><input type="checkbox" name="paid" defaultChecked={x?.paid ?? true} /> {t("Paid")}</label>
      <label>{t("Who approves")}<select name="approval" defaultValue={x?.approval ?? "manager"}>
        <option value="none">{t("Nobody: approved straight away")}</option>
        <option value="manager">{t("The time-off approver")}</option>
        <option value="hr">{t("HR")}</option>
        <option value="both">{t("The time-off approver, then HR")}</option>
      </select></label>
      <label className="inline"><input type="checkbox" name="needsAllocation" defaultChecked={x?.needs_allocation ?? false} /> {t("Limited by an allocation of days")}</label>
      <label className="inline"><input type="checkbox" name="allowNegative" defaultChecked={x?.allow_negative ?? false} /> {t("Allow going below zero")}</label>
      <label>{t("How many days below zero")}<input name="maxNegative" inputMode="decimal" defaultValue={x?.max_negative ?? "0"} /></label>
      <label className="inline"><input type="checkbox" name="countCalendarDays" defaultChecked={x?.count_calendar_days ?? false} /> {t("Count calendar days, not working days")}</label>
      <label className="inline"><input type="checkbox" name="needsDocument" defaultChecked={x?.needs_document ?? false} /> {t("Expects a supporting document")}</label>
      <fieldset className="swatches" aria-label={t("Colour")}>{LEAVE_COLORS.map((c, i) => <label key={i} className="swatch" style={{ background: c }}><input type="radio" name="color" value={i} defaultChecked={(x?.color ?? 0) === i} aria-label={t("Colour {n}", { n: i + 1 })} /><span /></label>)}</fieldset>
      {x && <label className="inline"><input type="checkbox" name="isActive" defaultChecked={x.is_active} /> {t("In use")}</label>}
    </>
  );
  const planFields = (p?: (typeof plans)[number]) => (
    <>
      <label>{t("Name")}<input name="name" required maxLength={80} defaultValue={p?.name ?? ""} /></label>
      <label>{t("Kind of leave")}<select name="typeId" defaultValue={p?.type_id}>{active.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <label>{t("Days each month")}<input name="daysPerMonth" required inputMode="decimal" placeholder="1.5" defaultValue={p ? String(Number(p.days_per_month)) : ""} /></label>
      <label>{t("Starts earning after (months of service)")}<input name="afterMonths" type="number" min={0} max={120} defaultValue={p?.after_months ?? 0} /></label>
      <label>{t("First month")}<input name="startsOn" type="date" required defaultValue={p?.starts_on ?? ""} /></label>
      {p && <label className="inline"><input type="checkbox" name="isActive" defaultChecked={p.is_active} /> {t("In use")}</label>}
    </>
  );

  return (
    <main>
      <ControlPanel crumbs={[{ label: t("People"), href: "/hr" }, { label: t("Time off setup") }]} />

      <div className="sec-head" id="leave-types">
        <h2>{t("Kinds of leave")}</h2>
        {canEdit && <AddDialog title={t("Add a kind of leave")} trigger={t("New")} where="inline"><Form action={saveLeaveTypeAction} submit={t("Add a kind of leave")}>{typeFields()}</Form></AddDialog>}
      </div>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Name")}</th><th>{t("Paid")}</th><th>{t("Who approves")}</th><th>{t("Limited by an allocation of days")}</th><th>{t("Status")}</th>{canEdit && <th />}</tr></thead>
        <tbody>
          {types.map((x) => (
            <tr key={x.id}>
              <td><span className="app-row"><i className="lcdot" style={{ background: LEAVE_COLORS[x.color % LEAVE_COLORS.length] }} /><b>{x.name}</b></span></td><td>{yes(x.paid)}</td><td>{{ none: t("Nobody"), manager: t("The time-off approver"), hr: t("HR"), both: t("The time-off approver, then HR") }[x.approval]}</td><td>{yes(x.needs_allocation)}</td>
              <td><span className={`badge ${x.is_active ? "ok" : ""}`}>{x.is_active ? t("In use") : t("Not in use")}</span></td>
              {canEdit && <td className="cfg-actions"><RowMenu><EditDialog title={t("Edit")} label={t("Edit")}><Form action={saveLeaveTypeAction} submit={t("Save")}><input type="hidden" name="id" value={x.id} />{typeFields(x)}</Form></EditDialog></RowMenu></td>}
            </tr>
          ))}
        </tbody>
      </table></div>

      <div className="sec-head" id="accruals">
        <h2>{t("Leave that builds up")}</h2>
        {canEdit && <AddDialog title={t("Add a plan")} trigger={t("New")} where="inline"><Form action={saveAccrualPlanAction} submit={t("Add a plan")}>{planFields()}</Form></AddDialog>}
      </div>
      <p className="muted">{t("A plan adds some days of a kind of leave every month for each person who has worked long enough. Months that were missed are made up, and a month is never credited twice.")}</p>
      {plans.length === 0 ? <p className="muted">{t("No plans yet.")}</p> : (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Name")}</th><th>{t("Kind of leave")}</th><th className="num">{t("Days each month")}</th><th className="num">{t("After (months)")}</th><th>{t("First month")}</th><th className="num">{t("Credited")}</th><th>{t("Status")}</th>{canEdit && <th />}</tr></thead>
          <tbody>
            {plans.map((p) => (
              <tr key={p.id}>
                <td><b>{p.name}</b></td><td>{p.type_name}</td><td className="num">{Number(p.days_per_month)}</td><td className="num">{p.after_months}</td><td>{p.starts_on}</td><td className="num">{p.credited}</td>
                <td><span className={`badge ${p.is_active ? "ok" : ""}`}>{p.is_active ? t("In use") : t("Not in use")}</span></td>
                {canEdit && (
                  <td className="cfg-actions">
                    <RowMenu>
                      <EditDialog title={t("Edit")} label={t("Edit")}><Form action={saveAccrualPlanAction} submit={t("Save")}><input type="hidden" name="id" value={p.id} />{planFields(p)}</Form></EditDialog>
                      <Form action={deleteAccrualPlanAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={p.id} /></Form>
                    </RowMenu>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {canEdit && plans.length > 0 && <Form action={runAccrualsAction} submit={t("Credit what is due now")} className="" tone="ghost">{null}</Form>}

      <h2>{t("Weekend")}</h2>
      <p className="muted">{t("Days that are not working days. Time off is counted without them.")}</p>
      {canEdit ? (
        <div className="card"><Form action={weekendAction} submit={t("Save")}><div className="checks-row">{days.map(([n, name]) => <label className="inline" key={n}><input type="checkbox" name="day" value={n} defaultChecked={weekend.includes(n)} /> {name}</label>)}</div></Form></div>
      ) : <p>{days.filter(([n]) => weekend.includes(n)).map(([, name]) => name).join(", ")}</p>}

      <div className="sec-head" id="holidays">
        <h2>{t("Company holidays")}</h2>
        {canEdit && <AddDialog title={t("Add a holiday")} trigger={t("New")} where="inline"><Form action={addHolidayAction} submit={t("Add a holiday")}><label>{t("Date")}<input name="day" type="date" required /></label><label>{t("Name")}<input name="name" required /></label></Form></AddDialog>}
      </div>
      {holidays.length === 0 ? <p className="muted">{t("No holidays yet.")}</p> : (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Date")}</th><th>{t("Name")}</th>{canEdit && <th />}</tr></thead>
          <tbody>{holidays.map((h) => (
            <tr key={h.id}><td>{h.day}</td><td><b>{h.name}</b></td>{canEdit && <td className="cfg-actions"><RowMenu><Form action={deleteHolidayFormAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={h.id} /></Form></RowMenu></td>}</tr>
          ))}</tbody>
        </table></div>
      )}
    </main>
  );
}
