import { notFound } from "next/navigation";
import { viewBooking } from "@modules/appointments/service";
import { getT } from "@/i18n/server";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { Form } from "../../../ui/form";
import { cancelAction } from "./actions";

export const dynamic = "force-dynamic";

/** The visitor's private page: the confirmation right after booking, and the way to cancel later. */
export default async function BookingPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ booked?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const t = await getT();
  const v = await rateLimit(rateKey("book-token", await clientAddress()), { limit: 60, windowSec: 60 });
  if (!v.ok) notFound();
  const b = await viewBooking(token).catch(() => null);
  if (!b) notFound();
  const when = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: b.timezone }).format(new Date(b.starts_at));
  const title = b.status === "cancelled" ? t("Appointment cancelled") : b.status === "pending" ? t("Request received") : sp.booked ? t("You are booked") : t("Your appointment");
  return (
    <main style={{ maxWidth: 520 }}>
      <h1>{title}</h1>
      <div className="card">
        <p><b>{b.type_name}</b> · {b.company}</p>
        <p>{when} ({b.timezone})</p>
        <p className="muted">{b.resource_name ?? t("With {name}", { name: b.staff_name })}{b.seats > 1 ? ` · ${t("{n} people", { n: b.seats })}` : ""}{b.location ? ` · ${b.location}` : ""}</p>
        {b.guests.length > 0 && <p className="muted small">{t("Guests: {list}", { list: b.guests.join(", ") })}</p>}
        {b.meet_url && b.status === "confirmed" && <p><a href={b.meet_url} target="_blank" rel="noreferrer">{t("Join the video call")}</a></p>}
        {b.status === "pending" && <p className="badge warn">{t("Waiting for confirmation. We will email you when it is confirmed.")}</p>}
        {b.status === "confirmed" && b.confirmation && <p style={{ whiteSpace: "pre-line" }}>{b.confirmation}</p>}
        {sp.booked && b.status !== "cancelled" && <p className="muted">{t("We emailed you the details and this link, in case you need to cancel.")}</p>}
      </div>
      {b.status === "cancelled" ? <p className="badge bad msg" role="status">{t("This appointment was cancelled.")}</p> : b.past ? null : b.can_cancel ? (
        <details><summary>{t("I can't make it")}</summary>
          <div className="card"><Form action={cancelAction} submit={t("Cancel the appointment")}><input type="hidden" name="token" value={token} /></Form></div>
        </details>
      ) : <p className="muted">{t("It is too late to cancel online (up to {h} hours before). Please contact {company}.", { h: b.min_cancel_hours, company: b.company })}</p>}
    </main>
  );
}
