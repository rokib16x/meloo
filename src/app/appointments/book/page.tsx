import Link from "next/link";
import { getType, listTypes, staffSlots } from "@modules/appointments/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { bookForCustomerAction } from "../actions";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Staff book for a customer (on the phone, at the desk): pick the kind, day, person (or party size), then a free time and the customer's details.
 * Any free time inside the kind's hours, without the visitor's notice and booking-window limits.
 */
export default async function BookForCustomer({ searchParams }: { searchParams: Promise<{ type?: string; date?: string; with?: string; seats?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const [kinds, manager] = await orNotFound(Promise.all([listTypes(s), userCan(s, "appointments.booking", "create")]));
  const usable = kinds.filter((k) => manager || k.staff.some((p) => p.id === s.userId));
  const k = UUID.test(sp.type ?? "") ? await getType(s, sp.type!).catch(() => null) : usable[0] ?? null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: k?.timezone ?? "Asia/Dhaka" }).format(new Date());
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date! : today;
  const staffChoices = k ? k.staff.filter((p) => manager || p.id === s.userId) : [];
  const who = k?.book_on === "staff" ? (staffChoices.find((p) => p.id === sp.with)?.id ?? (manager ? undefined : s.userId)) : undefined;
  const seats = Math.max(1, Math.min(1000, Number(sp.seats) || 1));
  const slots = k && k.is_active ? await staffSlots(s, k.id, date, { staffId: who, seats }) : [];
  const clock = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: k!.timezone }).format(new Date(iso));
  return (
    <main style={{ maxWidth: 760 }}>
      <ControlPanel crumbs={[{ label: t("Appointments"), href: "/appointments" }, { label: t("Bookings"), href: "/appointments/bookings" }, { label: t("Book for a customer") }]} />
      {usable.length === 0 ? <p className="muted">{t("There is no published appointment you can book. Ask a manager to add you to one.")}</p> : (
        <>
          <form className="toolbar card" action="/appointments/book">
            <label>{t("Appointment")} <select name="type" defaultValue={k?.id}>{usable.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
            <label>{t("Day")} <input type="date" name="date" defaultValue={date} min={today} /></label>
            {k?.book_on === "staff" && <label>{t("With")} <select name="with" defaultValue={who ?? ""}>{manager && <option value="">{t("Anyone free")}</option>}{staffChoices.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
            {k?.book_on === "resources" && k.manage_capacity && <label>{t("People")} <input type="number" name="seats" min={1} max={1000} defaultValue={seats} style={{ width: 80 }} /></label>}
            <button className="btn ghost" type="submit">{t("Show free times")}</button>
          </form>
          {k && (
            slots.length === 0 ? <p className="muted">{t("Nothing free on this day. Try another.")}</p> : (
              <div className="card"><Form action={bookForCustomerAction} submit={t("Book")}>
                <input type="hidden" name="typeId" value={k.id} />{who && <input type="hidden" name="staffId" value={who} />}<input type="hidden" name="seats" value={seats} />
                <fieldset><legend>{t("Time ({zone})", { zone: k.timezone })}</legend>
                  <div className="appt-slots">
                    {slots.map((x, i) => <label key={x.starts_at} className="inline"><input type="radio" name="startsAt" value={new Date(x.starts_at).toISOString()} required defaultChecked={i === 0} /> {clock(x.starts_at)}{k.book_on === "resources" && k.manage_capacity ? ` · ${t("{n} free", { n: x.free_seats })}` : ""}</label>)}
                  </div>
                </fieldset>
                <label>{t("Customer's name")}<input name="name" required maxLength={120} /></label>
                <label>{t("Email")}<input name="email" type="email" required maxLength={200} /></label>
                <label>{t("Phone (optional)")}<input name="phone" maxLength={40} /></label>
                {k.max_guests > 0 && <label>{t("Guests' emails (optional, up to {n})", { n: k.max_guests })}<input name="guests" maxLength={2000} placeholder="a@example.com, b@example.com" /></label>}
                {k.questions.map((q) => (
                  q.kind === "select" || q.kind === "radio"
                    ? <label key={q.id}>{q.label}<select name={`q-${q.id}`} defaultValue=""><option value="">—</option>{q.options.map((o) => <option key={o}>{o}</option>)}</select></label>
                    : q.kind === "checkbox"
                      ? <fieldset key={q.id}><legend>{q.label}</legend>{q.options.map((o) => <label key={o} className="inline"><input type="checkbox" name={`q-${q.id}`} value={o} /> {o}</label>)}</fieldset>
                      : <label key={q.id}>{q.label}{q.kind === "text" ? <textarea name={`q-${q.id}`} rows={2} maxLength={2000} /> : <input name={`q-${q.id}`} maxLength={200} />}</label>
                ))}
                <label>{t("Note (optional)")}<textarea name="note" rows={2} maxLength={1000} /></label>
                <p className="muted small">{t("The customer gets the booking email with a link to cancel.")}</p>
              </Form></div>
            )
          )}
          {k && !k.is_active && <p className="muted">{t("This appointment isn't published.")} <Link href={`/appointments/${k.id}`}>{t("Open it")}</Link></p>}
        </>
      )}
    </main>
  );
}
