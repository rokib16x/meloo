import Link from "next/link";
import { getWeekend, leaveCalendar, listDepartments, listHolidays, listMandatoryDays } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { leaveColor } from "../colors";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Who is off this month: one row per person who has time off, one column per day. */
export default async function LeaveOverview({ searchParams }: { searchParams: Promise<{ month?: string; dept?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const now = new Date();
  const [y, m] = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month!.split("-").map(Number) as [number, number] : [now.getUTCFullYear(), now.getUTCMonth() + 1];
  const dept = sp.dept && UUID.test(sp.dept) ? sp.dept : undefined;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const iso = (d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
  const from = iso(1), to = iso(days);
  const [spans, departments, weekend, holidays, mandatory] = await Promise.all([
    orNotFound(leaveCalendar(s, from, to, dept)), listDepartments(s).catch(() => []), getWeekend(s).catch(() => [5, 6]), listHolidays(s, y).catch(() => []), listMandatoryDays(s, y).catch(() => []),
  ]);
  const people = [...new Map(spans.map((x) => [x.employee_id, { name: x.employee_name, dept: x.department_name }])).entries()];
  const MONTHS = [t("January"), t("February"), t("March"), t("April"), t("May"), t("June"), t("July"), t("August"), t("September"), t("October"), t("November"), t("December")];
  const monthName = `${MONTHS[m - 1]} ${y}`;
  const shift = (k: number) => { const d = new Date(Date.UTC(y, m - 1 + k, 1)); return `/hr/leave/overview?month=${d.toISOString().slice(0, 7)}${dept ? `&dept=${dept}` : ""}`; };
  const today = new Date().toISOString().slice(0, 10);
  const off = (d: number) => weekend.includes(new Date(Date.UTC(y, m - 1, d)).getUTCDay());
  const special = (day: string) => holidays.find((h) => h.day === day)?.name ?? mandatory.find((x) => x.date_from <= day && x.date_to >= day && (!dept || !x.department_id || x.department_id === dept))?.name;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Time off"), href: "/hr/leave" }, { label: t("Overview") }]}>
        <div className="toolbar">
          <Link className="btn ghost" href={shift(-1)} aria-label={t("Previous month")}>‹</Link>
          <Link className="btn ghost" href={`/hr/leave/overview${dept ? `?dept=${dept}` : ""}`}>{t("Today")}</Link>
          <Link className="btn ghost" href={shift(1)} aria-label={t("Next month")}>›</Link>
          <b className="toyear">{monthName}</b>
          <form className="toolbar" action="/hr/leave/overview">
            <input type="hidden" name="month" value={`${y}-${String(m).padStart(2, "0")}`} />
            <select name="dept" defaultValue={dept ?? ""} aria-label={t("Department")}><option value="">{t("All departments")}</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</select>
            <button className="btn ghost" type="submit">{t("Show")}</button>
          </form>
        </div>
      </ControlPanel>
      {people.length === 0 ? (
        <div className="empty-teach">
          <h3>{t("Nobody is off this month")}</h3>
          <p className="muted">{t("Approved time off shows here for everyone, so a team can see who is away before planning.")}</p>
        </div>
      ) : (
        <div className="scroll"><table className="data tomonth">
          <thead>
            <tr><th>{t("Employee")}</th>{Array.from({ length: days }, (_, i) => <th key={i} className={`${off(i + 1) ? "off" : ""}${iso(i + 1) === today ? " today" : ""}${special(iso(i + 1)) ? " hol" : ""}`} title={special(iso(i + 1))}>{i + 1}</th>)}</tr>
          </thead>
          <tbody>
            {people.map(([id, p]) => (
              <tr key={id}>
                <th scope="row"><Link href={`/hr/employees/${id}`}>{p.name}</Link>{p.dept && <small className="muted"> · {p.dept}</small>}</th>
                {Array.from({ length: days }, (_, i) => {
                  const day = iso(i + 1);
                  const sp0 = spans.find((x) => x.employee_id === id && x.date_from <= day && x.date_to >= day);
                  const cls = [off(i + 1) && "off", sp0 && `lv ${sp0.state === "approved" ? "ok" : "wait"}`, sp0?.half_day && "half"].filter(Boolean).join(" ");
                  return (
                    <td key={i} className={cls} style={sp0 ? ({ "--lc": leaveColor(sp0.color) } as React.CSSProperties) : undefined} title={sp0 ? `${sp0.type_name ?? t("Time off")}${sp0.state !== "approved" ? ` (${t("waiting for approval")})` : ""}` : undefined}>
                      {sp0?.id ? <Link href={`/hr/leave/${sp0.id}`} aria-label={sp0.type_name ?? t("Time off")} /> : null}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </main>
  );
}
