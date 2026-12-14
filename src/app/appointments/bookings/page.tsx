import Link from "next/link";
import { getType, listBookings, type Booking, type BookingStatus } from "@modules/appointments/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { AllCheck, RowCheck, Selectable } from "../../ui/kit/list-selection";
import { parseSearch, termValues, type SearchSpec } from "../../ui/kit/search";
import { cancelBookingAction, cancelBookingsBulk, confirmBookingAction, confirmBookingsBulk } from "../actions";

export const dynamic = "force-dynamic";

/** Every booking, upcoming first by default: confirm the ones waiting, cancel, and see what the visitor answered. */
export default async function Bookings({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const spec: SearchSpec = {
    filters: [
      { key: "mine", label: t("My bookings"), group: "who" },
      { key: "upcoming", label: t("Upcoming"), group: "when" },
      { key: "pending", label: t("To confirm"), group: "status" }, { key: "confirmed", label: t("Confirmed"), group: "status" }, { key: "cancelled", label: t("Cancelled"), group: "status" },
    ],
    fields: [{ key: "customer", label: t("Customer") }, { key: "type", label: t("Appointment") }, { key: "staff", label: t("Staff") }, { key: "resource", label: t("Resource") }],
    groupBy: [{ key: "type", label: t("Appointment") }, { key: "staff", label: t("Staff") }, { key: "resource", label: t("Resource") }, { key: "status", label: t("Status") }, { key: "day", label: t("Day") }],
    views: ["list"],
    defaults: ["upcoming"],
  };
  const state = parseSearch(spec, raw);
  const on = (k: string) => state.filters.includes(k);
  const upcoming = on("upcoming");
  // Opened from a kind's card or page: that kind only (by id, so similar names don't mix), kept while searching.
  const typeId = typeof raw.type === "string" && /^[0-9a-f-]{36}$/i.test(raw.type) ? raw.type : undefined;
  const kind = typeId ? await getType(s, typeId).catch(() => null) : null;
  const base = kind ? `/appointments/bookings?type=${kind.id}` : "/appointments/bookings";
  const [rows, canWrite] = await orNotFound(Promise.all([
    listBookings(s, {
      upcoming, typeId: kind?.id, mine: on("mine"), statuses: (["pending", "confirmed", "cancelled"] as BookingStatus[]).filter(on),
      customers: [...termValues(state, "customer"), ...(state.q ? [state.q] : [])], types: termValues(state, "type"), staff: termValues(state, "staff"), resources: termValues(state, "resource"), limit: 500,
    }),
    userCan(s, "appointments.booking", "write"),
  ]));
  const STATUS: Record<BookingStatus, [string, string]> = { pending: [t("To confirm"), "warn"], confirmed: [t("Confirmed"), "ok"], cancelled: [t("Cancelled"), "bad"] };
  const fmt = (b: Booking, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: b.timezone }).format(new Date(b.starts_at));
  const when = (b: Booking) => fmt(b, { weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const day = (b: Booking) => new Intl.DateTimeFormat("en-CA", { timeZone: b.timezone }).format(new Date(b.starts_at));
  const groupOf = (b: Booking) => ({ type: b.type_name, staff: b.staff_name, resource: b.resource_name ?? "—", status: STATUS[b.status][0], day: day(b) } as Record<string, string>)[state.groupBy ?? ""] ?? "";
  const grouped = !!state.groupBy;
  const keys = grouped ? [...new Set(rows.map(groupOf))] : [""];
  const groups = keys.sort((a, b) => (upcoming ? a.localeCompare(b) : b.localeCompare(a))).map((g) => ({ name: g, rows: rows.filter((r) => !grouped || groupOf(r) === g) }));
  const open = (b: Booking) => b.status !== "cancelled" && Date.parse(b.ends_at) >= Date.now();
  // Managers handle every booking; each person handles their own.
  const mayHandle = (b: Booking) => canWrite || b.staff_id === s.userId;
  const handled = rows.filter((r) => open(r) && mayHandle(r));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Appointments"), href: "/appointments" }, ...(kind ? [{ label: kind.name, href: `/appointments/${kind.id}` }] : []), { label: t("Bookings") }]} search={{ base, spec, state, placeholder: t("Search bookings") }}
        actions={<Link className="btn" href={kind ? `/appointments/book?type=${kind.id}` : "/appointments/book"}>{t("New")}</Link>} />
      {typeof raw.booked === "string" && <p className="badge ok" role="status">{t("Booked. We emailed the customer.")}</p>}
      {rows.length === 0 ? (
        <div className="empty-teach">
          <h3>{t("No bookings match this search.")}</h3>
          <p className="muted">{t("Customers book on an appointment's page. Share its link from the Appointments screen.")}</p>
          <p><Link className="btn" href="/appointments">{t("Appointments")}</Link></p>
        </div>
      ) : (
        <Selectable ids={handled.map((r) => r.id)} actions={handled.length ? [{ label: t("Confirm"), run: confirmBookingsBulk }, { label: t("Cancel bookings"), run: cancelBookingsBulk, menu: true }] : []}>
          <div className="scroll"><table className="data">
            <thead><tr>{handled.length > 0 && <AllCheck />}<th>{t("When")}</th><th>{t("Customer")}</th><th>{t("Appointment")}</th><th>{t("Staff")}</th><th>{t("Contact")}</th><th>{t("Status")}</th><th /></tr></thead>
            <tbody>
              {groups.flatMap((g) => [
                ...(grouped ? [<tr className="ghead" key={`g-${g.name}`}><td colSpan={8}>{g.name} ({g.rows.length})</td></tr>] : []),
                ...g.rows.map((b) => (
                  <tr key={b.id} data-id={b.id}>
                    {handled.length > 0 && (open(b) && mayHandle(b) ? <RowCheck id={b.id} /> : <td />)}
                    <td className="num">{when(b)}<br /><small className="muted">{b.timezone}</small></td>
                    <td><b>{b.name}</b>{b.seats > 1 && <span className="muted"> · {t("{n} people", { n: b.seats })}</span>}
                      {b.guests.length > 0 && <div className="muted small">{t("Guests: {list}", { list: b.guests.join(", ") })}</div>}
                      {b.booked_by_name && <div className="muted small">{t("Booked by {name}", { name: b.booked_by_name })}</div>}
                      {b.rating && <div className="small" aria-label={t("Rating")}>{"★".repeat(b.rating)}{"☆".repeat(5 - b.rating)}{b.rating_note ? ` ${b.rating_note}` : ""}</div>}
                      {b.note && <div className="muted small">{b.note}</div>}
                      {b.answers.length > 0 && <dl className="appt-answers">{b.answers.map((a, i) => <div key={i} style={{ display: "contents" }}><dt>{a.question}</dt><dd>{a.answer}</dd></div>)}</dl>}
                    </td>
                    <td>{b.type_name}</td><td>{b.resource_name ?? b.staff_name}</td>
                    <td>{b.email}{b.phone ? <><br />{b.phone}</> : null}{b.meet_url && <><br /><a href={b.meet_url} target="_blank" rel="noreferrer">{t("Video link")}</a></>}</td>
                    <td><span className={`badge ${STATUS[b.status][1]}`}>{STATUS[b.status][0]}</span></td>
                    <td className="appt-acts">
                      {mayHandle(b) && b.status === "pending" && open(b) && <Form action={confirmBookingAction} submit={t("Confirm")} className="">{<input type="hidden" name="id" value={b.id} />}</Form>}
                      {mayHandle(b) && open(b) && <Form action={cancelBookingAction} submit={b.status === "pending" ? t("Decline") : t("Cancel")} className="" tone="ghost" confirm={t("Cancel this booking? The customer is emailed.")}><input type="hidden" name="id" value={b.id} /></Form>}
                    </td>
                  </tr>
                )),
              ])}
            </tbody>
          </table></div>
        </Selectable>
      )}
      {rows.length >= 500 && <p className="muted">{t("Showing the first {n}. Narrow the search to see the rest.", { n: 500 })}</p>}
    </main>
  );
}
