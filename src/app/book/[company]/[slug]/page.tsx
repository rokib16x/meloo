import Link from "next/link";
import { publicSlots } from "@modules/appointments/service";
import { getT } from "@/i18n/server";
import { loadType } from "./load";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CODE = /^[a-z0-9]{8,16}$/;

/**
 * Pick a day, then a time (and a person, when the kind lets the visitor choose, or a shared link names one). Days are on the appointment's own clock.
 * A kind booked on resources asks for the party size first; a kind with listed times offers only the days that have one.
 */
export default async function BookPage({ params, searchParams }: { params: Promise<{ company: string; slug: string }>; searchParams: Promise<{ date?: string; with?: string; seats?: string; l?: string }> }) {
  const { company, slug } = await params;
  const sp = await searchParams;
  const { tenantId, type } = await loadType(company, slug);
  const t = await getT();
  const link = CODE.test(sp.l ?? "") ? sp.l : undefined;
  const staffKind = type.book_on === "staff";
  const pickable = staffKind && !link && type.assign === "visitor" && type.staff.length > 1;
  // A shared link may name the person even on a kind that assigns automatically; the booking checks the link again.
  const who = staffKind && (pickable || link) && UUID.test(sp.with ?? "") && type.staff.some((p) => p.id === sp.with) ? sp.with : undefined;
  const seats = type.manage_capacity && type.book_on === "resources" ? Math.max(1, Math.min(type.max_seats || 1, Number(sp.seats) || 1)) : 1;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: type.timezone }).format(new Date());
  const span = Math.min(type.max_days_ahead, 21);
  const start = type.date_from && type.date_from > today ? type.date_from : today;
  const days = type.schedule === "custom"
    ? type.slot_days.filter((d) => d >= today).slice(0, 30)
    : Array.from({ length: span + 1 }, (_, i) => new Date(Date.parse(`${start}T00:00:00Z`) + i * 86400_000).toISOString().slice(0, 10)).filter((d) => !type.date_to || d <= type.date_to);
  const date = days.includes(sp.date ?? "") ? sp.date! : days[0] ?? today;
  const slots = days.length ? await publicSlots(tenantId, type.id, date, undefined, who, seats) : [];
  const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const clock = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: type.timezone }).format(new Date(iso));
  const here = (q: Record<string, string | undefined>) => {
    const u = new URLSearchParams(Object.entries({ date, with: who, seats: seats > 1 ? String(seats) : undefined, l: link, ...q }).filter((e): e is [string, string] => !!e[1]));
    return `/book/${company}/${slug}?${u}`;
  };
  return (
    <main style={{ maxWidth: 620 }}>
      <h1>{type.name}</h1>
      <p className="lead">{staffKind ? t("{company}: {minutes} minutes with {staff}", { company: type.company, minutes: type.duration_minutes, staff: type.staff_name }) : t("{company}: {minutes} minutes", { company: type.company, minutes: type.duration_minutes })}{type.location ? ` · ${type.location}` : ""}</p>
      {type.intro && <p style={{ whiteSpace: "pre-line" }}>{type.intro}</p>}
      {type.description && <p className="muted" style={{ whiteSpace: "pre-line" }}>{type.description}</p>}
      {pickable && (
        <p className="toolbar" aria-label={t("With")}>
          <Link href={here({ with: "" })} className={`chip${who ? "" : " on"}`}>{t("Anyone")}</Link>
          {type.staff.map((p) => <Link key={p.id} href={here({ with: p.id })} className={`chip${who === p.id ? " on" : ""}`}>{p.name}</Link>)}
        </p>
      )}
      {type.book_on === "resources" && type.manage_capacity && (
        <form className="toolbar" action={`/book/${company}/${slug}`}>
          <input type="hidden" name="date" value={date} />
          <label>{t("How many people?")} <input type="number" name="seats" min={1} max={type.max_seats || 1} defaultValue={seats} style={{ width: 80 }} /></label>
          <button className="btn ghost" type="submit">{t("Show free times")}</button>
        </form>
      )}
      <p className="muted">{t("Times are on the {zone} clock.", { zone: type.timezone })}</p>
      {days.length === 0 && <p className="muted">{t("There are no times open for booking right now.")}</p>}
      <p className="toolbar" aria-label={t("Day")}>
        {days.map((d) => <Link key={d} href={here({ date: d })} className={`chip${d === date ? " on" : ""}`}>{dayLabel(d)}</Link>)}
      </p>
      {slots.length === 0 ? <p className="muted">{t("Nothing free on this day. Try another.")}</p> : (
        <div className="slot-grid">
          {slots.map((s) => <Link key={s.starts_at} className="btn ghost" href={`/book/${company}/${slug}/choose?${new URLSearchParams({ at: new Date(s.starts_at).toISOString(), ...(who ? { with: who } : {}), ...(seats > 1 ? { seats: String(seats) } : {}), ...(link ? { l: link } : {}) })}`}>{clock(s.starts_at)}</Link>)}
        </div>
      )}
    </main>
  );
}
