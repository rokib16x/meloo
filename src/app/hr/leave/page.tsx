import { balances, listAllocations, listEmployees, listLeave, listLeaveTypes, myEmployee, type LeaveRow } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { cancelLeaveAction, createAllocationAction, decideLeaveAction, deleteAllocationAction, requestLeaveAction } from "../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function LeavePage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const [types, me, canDecide, officer] = await orNotFound(Promise.all([listLeaveTypes(s), myEmployee(s), userCan(s, "hr.leave", "approve"), userCan(s, "hr.allocation", "create")]));
  const [mine, bal, toDecide, all, employees, allocations] = await Promise.all([
    me ? listLeave(s, { mine: true, pageSize: 30 }) : Promise.resolve({ rows: [] as LeaveRow[], total: 0 }),
    me ? balances(s, me.id) : Promise.resolve([]),
    canDecide ? listLeave(s, { toDecide: true, pageSize: 50 }) : Promise.resolve({ rows: [] as LeaveRow[], total: 0 }),
    officer ? listLeave(s, { states: ["approved", "requested"], from: new Date().toISOString().slice(0, 10), pageSize: 40 }) : Promise.resolve({ rows: [] as LeaveRow[], total: 0 }),
    officer ? listEmployees(s, { state: "active", pageSize: 200 }) : Promise.resolve({ rows: [], total: 0 }),
    officer ? listAllocations(s) : Promise.resolve([]),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const stateName = (x: string) => (x === "requested" ? t("Waiting") : x === "approved" ? t("Approved") : x === "refused" ? t("Refused") : t("Cancelled"));
  const row = (l: LeaveRow, actions: "decide" | "cancel" | "none") => (
    <tr key={l.id}>
      <td>{l.number}</td><td>{l.employee_name}</td><td>{l.type_name}</td><td>{l.date_from}{l.date_to !== l.date_from ? ` → ${l.date_to}` : ""}{l.half_day ? ` (${t("half day")})` : ""}</td><td className="num" style={right}>{l.days}</td><td>{l.reason ?? ""}</td>
      <td><span className={`badge ${l.state === "approved" ? "ok" : l.state === "requested" ? "warn" : "bad"}`}>{stateName(l.state)}</span></td>
      <td>
        {actions === "decide" && (
          <Form action={decideLeaveAction} submit={t("Approve")} className="inline-row"><input type="hidden" name="id" value={l.id} /><input type="hidden" name="decision" value="approve" /></Form>
        )}
        {actions === "decide" && (
          <Form action={decideLeaveAction} submit={t("Refuse")} className="inline-row"><input type="hidden" name="id" value={l.id} /><input type="hidden" name="decision" value="refuse" /><input name="note" required placeholder={t("Why?")} /></Form>
        )}
        {actions === "cancel" && (l.state === "requested" || (l.state === "approved" && l.date_from >= today)) && <Form action={cancelLeaveAction} submit={t("Cancel")} className=""><input type="hidden" name="id" value={l.id} /></Form>}
      </td>
    </tr>
  );
  const head = <thead><tr><th>{t("Request")}</th><th>{t("Who")}</th><th>{t("Kind")}</th><th>{t("Dates")}</th><th style={right}>{t("Days")}</th><th>{t("Reason")}</th><th>{t("Status")}</th><th /></tr></thead>;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("People"), href: "/hr" }, { label: t("Time off") }]} />
      {sp.f === "decide" && toDecide.total === 0 && <p className="muted">{t("Nothing is waiting for you.")}</p>}
      {canDecide && toDecide.total > 0 && (
        <>
          <h2>{t("Waiting for your decision")}</h2>
          <div className="scroll"><table className="data">{head}<tbody>{toDecide.rows.map((l) => row(l, "decide"))}</tbody></table></div>
        </>
      )}
      {me ? (
        <>
          <h2>{t("My balance")}</h2>
          <div className="dgrid">
            {bal.map((b) => (
              <section className="dcard" key={b.type_id}><h3>{b.type_name}</h3>
                {b.needs_allocation ? <div className="figs"><div className="fig"><span>{t("Allocated")}</span><b>{b.allocated}</b></div><div className="fig"><span>{t("Taken")}</span><b>{b.taken}</b></div><div className="fig"><span>{t("Waiting")}</span><b>{b.pending}</b></div><div className="fig"><span>{t("Left")}</span><b>{b.remaining}</b></div></div>
                  : <div className="figs"><div className="fig"><span>{t("Taken")}</span><b>{b.taken}</b></div><div className="fig"><span>{t("Waiting")}</span><b>{b.pending}</b></div></div>}
              </section>
            ))}
          </div>
          <h2>{t("Ask for time off")}</h2>
          <div className="card" style={{ maxWidth: 620 }}>
            <Form action={requestLeaveAction} submit={t("Send request")}>
              <label>{t("Kind")}<select name="typeId">{types.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
              <label>{t("First day")}<input name="dateFrom" type="date" required defaultValue={today} /></label>
              <label>{t("Last day")}<input name="dateTo" type="date" /></label>
              <label className="inline"><input type="checkbox" name="halfDay" /> {t("Half a day")}</label>
              <label>{t("Reason")}<input name="reason" /></label>
            </Form>
          </div>
          <h2>{t("My requests")}</h2>
          <div className="scroll"><table className="data">{head}<tbody>{mine.rows.map((l) => row(l, "cancel"))}{mine.rows.length === 0 && <tr><td colSpan={8} className="muted">{t("No requests yet.")}</td></tr>}</tbody></table></div>
        </>
      ) : <p className="note">{t("You are not on the people list yet, so you can't ask for time off. Ask HR to add you.")}</p>}
      {officer && (
        <>
          <h2>{t("Coming up (everyone)")}</h2>
          <div className="scroll"><table className="data">{head}<tbody>{all.rows.map((l) => row(l, "cancel"))}{all.rows.length === 0 && <tr><td colSpan={8} className="muted">{t("Nothing planned.")}</td></tr>}</tbody></table></div>
          <h2>{t("Allocations")}</h2>
          <div className="scroll"><table className="data"><thead><tr><th>{t("Who")}</th><th>{t("Kind")}</th><th style={right}>{t("Days")}</th><th>{t("Valid")}</th><th /></tr></thead>
            <tbody>{allocations.map((a) => <tr key={a.id}><td>{a.employee_name}</td><td>{a.type_name}</td><td className="num" style={right}>{a.days}</td><td>{a.valid_from}{a.valid_to ? ` → ${a.valid_to}` : ""}</td><td><form action={deleteAllocationAction}><input type="hidden" name="id" value={a.id} /><button className="btn ghost small" type="submit">{t("Remove")}</button></form></td></tr>)}{allocations.length === 0 && <tr><td colSpan={5} className="muted">{t("None yet.")}</td></tr>}</tbody></table></div>
          <div className="card" style={{ maxWidth: 620, marginTop: 12 }}>
            <Form action={createAllocationAction} submit={t("Allocate days")}>
              <label>{t("Employee")}<select name="employeeId">{employees.rows.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
              <label>{t("Kind")}<select name="typeId">{types.filter((x) => x.needs_allocation).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
              <label>{t("Days")}<input name="days" inputMode="decimal" required placeholder="20" /></label>
              <label>{t("Valid from")}<input name="validFrom" type="date" defaultValue={`${new Date().getUTCFullYear()}-01-01`} required /></label>
              <label>{t("Valid until")}<input name="validTo" type="date" defaultValue={`${new Date().getUTCFullYear()}-12-31`} /></label>
              <label>{t("Note")}<input name="note" /></label>
            </Form>
          </div>
        </>
      )}
    </main>
  );
}
