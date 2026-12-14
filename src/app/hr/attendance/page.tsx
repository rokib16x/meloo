import { attendanceSummary, listAttendance, whoIsIn } from "@modules/hr/attendance";
import { listEmployees, myEmployee } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { KpiStrip } from "../../ui/kit/dashboard";
import { addAttendanceAction, checkInAction, checkOutAction, deleteAttendanceAction } from "../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";
const stamp = (v: string | null) => (v ? new Date(v).toISOString().slice(0, 16).replace("T", " ") : "—");

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const today = new Date().toISOString().slice(0, 10);
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : `${today.slice(0, 8)}01`;
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : today;
  const [me, adjust] = await orNotFound(Promise.all([myEmployee(s), userCan(s, "hr.attendance", "adjust")]));
  const [list, summary, inNow, employees] = await orNotFound(Promise.all([
    listAttendance(s, { from, to, pageSize: 100 }), attendanceSummary(s, { from, to }), whoIsIn(s), adjust ? listEmployees(s, { state: "active", pageSize: 200 }) : Promise.resolve({ rows: [], total: 0 }),
  ]));
  const open = list.rows.find((r) => r.open && r.employee_id === me?.id) ?? (me ? (await listAttendance(s, { mine: true, openOnly: true, pageSize: 1 })).rows[0] : undefined);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("People"), href: "/hr" }, { label: t("Attendance") }]} />
      {me && (
        <div className="card" style={{ maxWidth: 420, marginBottom: 16 }}>
          {open ? <p>{t("You checked in at {time}.", { time: stamp(open.check_in) })}</p> : <p className="muted">{t("You are not checked in.")}</p>}
          {open ? <Form action={checkOutAction} submit={t("Check out")} className=""><input type="hidden" name="x" value="1" /></Form> : <Form action={checkInAction} submit={t("Check in")} className=""><input type="hidden" name="x" value="1" /></Form>}
        </div>
      )}
      <KpiStrip items={[
        { label: t("At work now"), value: String(inNow.length) },
        { label: t("Hours in period"), value: summary.reduce((n, x) => n + Number(x.hours), 0).toFixed(2) },
        { label: t("Overtime in period"), value: summary.reduce((n, x) => n + Number(x.overtime), 0).toFixed(2), tone: summary.some((x) => Number(x.overtime) > 0) ? "warn" : undefined },
      ]} />
      <form className="toolbar" method="get">
        <label className="inline">{t("From")} <input type="date" name="from" defaultValue={from} /></label>
        <label className="inline">{t("To")} <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn" type="submit">{t("Show")}</button>
      </form>
      {summary.length > 0 && (
        <div className="scroll"><table className="data">
          <thead><tr><th>{t("Employee")}</th><th className="num">{t("Days")}</th><th className="num">{t("Hours")}</th><th className="num">{t("Overtime")}</th></tr></thead>
          <tbody>{summary.map((x) => <tr key={x.employee_id}><td>{x.employee_name}</td><td className="num">{x.days}</td><td className="num">{x.hours}</td><td className="num">{x.overtime}</td></tr>)}</tbody>
        </table></div>
      )}
      <h2>{t("Records")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Employee")}</th><th>{t("Checked in")}</th><th>{t("Checked out")}</th><th className="num">{t("Hours")}</th><th>{t("Note")}</th><th /></tr></thead>
        <tbody>
          {list.rows.map((r) => (
            <tr key={r.id}><td>{r.employee_name}</td><td>{stamp(r.check_in)}</td><td>{r.open ? <span className="badge ok">{t("At work")}</span> : stamp(r.check_out)}</td><td className="num">{r.hours}</td><td>{r.note ?? ""}{r.source === "manual" ? ` (${t("added by HR")})` : ""}</td>
              <td>{adjust && <RowMenu><Form action={deleteAttendanceAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={r.id} /></Form></RowMenu>}</td></tr>
          ))}
          {list.rows.length === 0 && <tr><td colSpan={6} className="muted">{t("No attendance in this period.")}</td></tr>}
        </tbody>
      </table></div>
      {adjust && (
        <div className="card" style={{ maxWidth: 520, marginTop: 16 }}>
          <h3>{t("Add a missing record")}</h3>
          <Form action={addAttendanceAction} submit={t("Add record")}>
            <label>{t("Employee")}<select name="employeeId" required>{employees.rows.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
            <label>{t("Checked in")}<input type="datetime-local" name="checkIn" required /></label>
            <label>{t("Checked out")}<input type="datetime-local" name="checkOut" /></label>
            <label>{t("Note")}<input name="note" maxLength={300} /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
