import Link from "next/link";
import { balances, getWeekend, listHolidays, listLeave, listLeaveTypes, listMandatoryDays, myEmployee, type LeaveRow } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { AddDialog } from "@/app/ui/kit/dialogs";
import { requestLeaveAction } from "../actions";
import { leaveColor } from "./colors";
import { YearCalendar } from "./year-calendar";

export const dynamic = "force-dynamic";

/** My time off: what is left of each kind, a year calendar of my days off, and the year's mandatory days and public holidays. */
export default async function MyTimeOff({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const thisYear = new Date().getUTCFullYear();
  const year = /^\d{4}$/.test(sp.year ?? "") ? Number(sp.year) : thisYear;
  const [types, me, canDecide] = await orNotFound(Promise.all([listLeaveTypes(s), myEmployee(s), userCan(s, "hr.leave", "approve")]));
  const [bal, mine, holidays, mandatory, weekend, toDecide] = await Promise.all([
    me ? balances(s, me.id) : Promise.resolve([]),
    me ? listLeave(s, { mine: true, from: `${year}-01-01`, to: `${year}-12-31`, pageSize: 200 }) : Promise.resolve({ rows: [] as LeaveRow[], total: 0 }),
    listHolidays(s, year).catch(() => []),
    listMandatoryDays(s, year).catch(() => []),
    getWeekend(s).catch(() => [5, 6]),
    canDecide ? listLeave(s, { toDecide: true, pageSize: 1 }) : Promise.resolve({ rows: [], total: 0 }),
  ]);
  const myMandatory = mandatory.filter((m) => !m.department_id || m.department_id === me?.department_id);
  const today = new Date().toISOString().slice(0, 10);
  const waiting = mine.rows.filter((l) => l.state === "requested" || l.state === "second").length;
  const newRequest = me && (
    <AddDialog title={t("New time off request")} trigger={t("New request")}>
      <Form action={requestLeaveAction} submit={t("Send request")}>
        <label>{t("Kind")}<select name="typeId">{types.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>{t("First day")}<input name="dateFrom" type="date" required defaultValue={today} /></label>
        <label>{t("Last day")}<input name="dateTo" type="date" /></label>
        <label className="inline"><input type="checkbox" name="halfDay" /> {t("Half a day")}</label>
        <label>{t("Which half")}<select name="halfDayPeriod"><option value="am">{t("Morning")}</option><option value="pm">{t("Afternoon")}</option></select></label>
        <label>{t("Description")}<input name="reason" /></label>
      </Form>
    </AddDialog>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("My time off") }]} actions={newRequest}>
        <div className="toolbar">
          <Link className="btn ghost" href={`/hr/leave?year=${year - 1}`} aria-label={t("Previous year")}>‹</Link>
          <Link className="btn ghost" href="/hr/leave">{t("Today")}</Link>
          <Link className="btn ghost" href={`/hr/leave?year=${year + 1}`} aria-label={t("Next year")}>›</Link>
          <b className="toyear">{year}</b>
        </div>
      </ControlPanel>
      {!me ? (
        <div className="empty-teach">
          <h3>{t("You are not on the people list yet")}</h3>
          <p className="muted">{t("Time off is asked for and counted per employee. Ask HR to add you, then your balance and calendar show here.")}</p>
        </div>
      ) : (
        <>
          <div className="tocards">
            {bal.filter((b) => b.needs_allocation).map((b) => (
              <section className="tocard" key={b.type_id} style={{ "--lc": leaveColor(types.find((x) => x.id === b.type_id)?.color) } as React.CSSProperties}>
                <b className="tocard-n">{b.remaining}</b>
                <span className="tocard-t">{b.type_name}</span>
                <small>{t("{taken} taken of {allocated}", { taken: b.taken, allocated: b.allocated })}{Number(b.pending) > 0 ? ` · ${t("{n} waiting", { n: b.pending })}` : ""}</small>
              </section>
            ))}
            {waiting > 0 && <Link className="tocard tocard-wait" href="/hr/leave/requests?f=mine"><b className="tocard-n">{waiting}</b><span className="tocard-t">{t("Waiting for approval")}</span><small>{t("My requests")}</small></Link>}
            {canDecide && toDecide.total > 0 && <Link className="tocard tocard-wait" href="/hr/leave/requests"><b className="tocard-n">{toDecide.total}</b><span className="tocard-t">{t("Waiting for my decision")}</span><small>{t("Requests")}</small></Link>}
          </div>
          <div className="toview">
            <YearCalendar year={year} weekend={weekend}
              leaves={mine.rows.filter((l) => l.state !== "cancelled").map((l) => ({ id: l.id, date_from: l.date_from, date_to: l.date_to, state: l.state, color: l.type_color, type_name: l.type_name }))}
              holidays={holidays.map((h) => ({ from: h.day, to: h.day, name: h.name }))} mandatory={myMandatory.map((m) => ({ from: m.date_from, to: m.date_to, name: m.name }))} />
            <aside className="toside">
              <h4>{t("Kinds of leave")}</h4>
              <ul className="tolegend">{types.map((x) => <li key={x.id}><i style={{ background: leaveColor(x.color) }} />{x.name}</li>)}</ul>
              <h4>{t("Legend")}</h4>
              <ul className="tolegend">
                <li><i className="lg ok" />{t("Approved")}</li>
                <li><i className="lg wait" />{t("Waiting for approval")}</li>
                <li><i className="lg no" />{t("Refused")}</li>
              </ul>
              <h4>{t("Mandatory days")}</h4>
              {myMandatory.length === 0 ? <p className="muted">{t("None this year.")}</p> : <ul className="tolist">{myMandatory.map((m) => <li key={m.id}><span className="bad-t">{m.date_from}{m.date_to !== m.date_from ? ` → ${m.date_to}` : ""}</span> {m.name}</li>)}</ul>}
              <h4>{t("Public holidays")}</h4>
              {holidays.length === 0 ? <p className="muted">{t("None this year.")}</p> : <ul className="tolist">{holidays.map((h) => <li key={h.id}><span className="muted">{h.day}</span> {h.name}</li>)}</ul>}
            </aside>
          </div>
        </>
      )}
    </main>
  );
}
