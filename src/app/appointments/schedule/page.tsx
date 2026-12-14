import Link from "next/link";
import { listBookings, listClosings, listResources, listStaffChoices, type Booking } from "@modules/appointments/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";

export const dynamic = "force-dynamic";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

/**
 * The week's bookings on a board: one row per person (or per resource), one column per day. Days are each kind's own clock, worked out in the database,
 * so a late-evening booking sits on the day the customer booked. Closing days are shaded.
 */
export default async function Schedule({ searchParams }: { searchParams: Promise<{ by?: string; week?: string; mine?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const byResource = sp.by === "resource";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
  const anchor = DAY.test(sp.week ?? "") ? sp.week! : today;
  const dow = (new Date(`${anchor}T00:00:00Z`).getUTCDay() + 6) % 7;
  const start = addDays(anchor, -dow);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const [rows, closings, canEdit] = await orNotFound(Promise.all([
    listBookings(s, { dayFrom: days[0], dayTo: days[6], statuses: ["pending", "confirmed"], mine: sp.mine === "1", limit: 500 }),
    listClosings(s, { past: true }),
    userCan(s, "appointments.type", "write"),
  ]));
  const lanes = byResource
    ? (await listResources(s, true)).filter((r) => r.is_active || rows.some((b) => b.resource_id === r.id)).map((r) => ({ id: r.id, name: r.name, sub: t("{n} people", { n: r.capacity }) }))
    : (await listStaffChoices(s)).filter((p) => rows.some((b) => b.staff_id === p.id && !b.resource_id) || p.id === s.userId).map((p) => ({ id: p.id, name: p.name, sub: "" }));
  const laneOf = (b: Booking) => (byResource ? b.resource_id : b.resource_id ? null : b.staff_id);
  const closed = (d: string) => closings.find((c) => d >= c.date_from && d <= c.date_to);
  const q = (extra: Record<string, string>) => `/appointments/schedule?${new URLSearchParams({ ...(byResource ? { by: "resource" } : {}), ...(sp.mine === "1" ? { mine: "1" } : {}), week: start, ...extra })}`;
  const head = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Appointments"), href: "/appointments" }, { label: t("Schedule") }]}
        actions={<>
          <Link className="btn" href="/appointments/book">{t("New")}</Link>
          {canEdit && <Link className="btn ghost" href="/appointments/closing">{t("Add closing day")}</Link>}
        </>}>
        <p className="toolbar">
          <Link href={q({ week: addDays(start, -7) })} aria-label={t("Previous week")}>←</Link>
          <b>{head(days[0]!)} – {head(days[6]!)}</b>
          <Link href={q({ week: addDays(start, 7) })} aria-label={t("Next week")}>→</Link>
          <Link href={q({ week: today })}>{t("Today")}</Link>
          <Link href={`/appointments/schedule?${new URLSearchParams({ week: start })}`} className={`chip${byResource ? "" : " on"}`}>{t("By staff")}</Link>
          <Link href={`/appointments/schedule?${new URLSearchParams({ by: "resource", week: start })}`} className={`chip${byResource ? " on" : ""}`}>{t("By resource")}</Link>
          {!byResource && <Link href={q({ mine: sp.mine === "1" ? "" : "1" })} className={`chip${sp.mine === "1" ? " on" : ""}`}>{t("Only mine")}</Link>}
        </p>
      </ControlPanel>
      <div className="scroll"><table className="data appt-board">
        <thead><tr><th>{byResource ? t("Resource") : t("Staff")}</th>{days.map((d) => <th key={d} className={d === today ? "today" : undefined}>{head(d)}{closed(d) && <><br /><small className="muted">{closed(d)!.reason}</small></>}</th>)}</tr></thead>
        <tbody>
          {lanes.map((l) => (
            <tr key={l.id}>
              <th scope="row">{l.name}{l.sub && <><br /><small className="muted">{l.sub}</small></>}</th>
              {days.map((d) => {
                const here = rows.filter((b) => laneOf(b) === l.id && b.local_day === d);
                return (
                  <td key={d} className={closed(d) ? "closed" : undefined}>
                    {here.map((b) => (
                      <div key={b.id} className={`appt-chip ${b.status === "pending" ? "warn" : ""}`}>
                        <b className="num">{b.local_time}–{b.local_end}</b> {b.name}{b.seats > 1 ? ` (${b.seats})` : ""}
                        <br /><small className="muted">{b.type_name}{b.status === "pending" ? ` · ${t("To confirm")}` : ""}</small>
                      </div>
                    ))}
                  </td>
                );
              })}
            </tr>
          ))}
          {lanes.length === 0 && <tr><td colSpan={8} className="muted">{byResource ? t("No resources yet. Add them under Configuration > Resources.") : t("No bookings this week.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
