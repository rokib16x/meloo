import Link from "next/link";
import { publicSlots } from "@modules/appointments/service";
import { getT } from "@/i18n/server";
import { loadType } from "./load";

export const dynamic = "force-dynamic";

/** Pick a day, then a time. Days are on the appointment's own clock. */
export default async function BookPage({ params, searchParams }: { params: Promise<{ company: string; slug: string }>; searchParams: Promise<{ date?: string }> }) {
  const { company, slug } = await params;
  const sp = await searchParams;
  const { tenantId, type } = await loadType(company, slug);
  const t = await getT();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: type.timezone }).format(new Date());
  const span = Math.min(type.max_days_ahead, 21);
  const days = Array.from({ length: span + 1 }, (_, i) => new Date(Date.parse(`${today}T00:00:00Z`) + i * 86400_000).toISOString().slice(0, 10));
  const date = days.includes(sp.date ?? "") ? sp.date! : days[0]!;
  const slots = await publicSlots(tenantId, type.id, date);
  const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const clock = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: type.timezone }).format(new Date(iso));
  return (
    <main style={{ maxWidth: 620 }}>
      <h1>{type.name}</h1>
      <p className="lead">{t("{company}: {minutes} minutes with {staff}", { company: type.company, minutes: type.duration_minutes, staff: type.staff_name })}{type.location ? ` · ${type.location}` : ""}</p>
      {type.description && <p>{type.description}</p>}
      <p className="muted">{t("Times are on the {zone} clock.", { zone: type.timezone })}</p>
      <p className="toolbar" aria-label={t("Day")}>
        {days.map((d) => <Link key={d} href={`/book/${company}/${slug}?date=${d}`} className={`chip${d === date ? " on" : ""}`}>{dayLabel(d)}</Link>)}
      </p>
      {slots.length === 0 ? <p className="muted">{t("Nothing free on this day. Try another.")}</p> : (
        <div className="slot-grid">
          {slots.map((s) => <Link key={s.starts_at} className="btn ghost" href={`/book/${company}/${slug}/choose?at=${encodeURIComponent(new Date(s.starts_at).toISOString())}`}>{clock(s.starts_at)}</Link>)}
        </div>
      )}
    </main>
  );
}
