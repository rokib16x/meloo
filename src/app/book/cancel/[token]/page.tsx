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
  return (
    <main style={{ maxWidth: 520 }}>
      <h1>{b.status === "cancelled" ? t("Appointment cancelled") : sp.booked ? t("You are booked") : t("Your appointment")}</h1>
      <div className="card">
        <p><b>{b.type_name}</b> · {b.company}</p>
        <p>{when} ({b.timezone})</p>
        {sp.booked && b.status === "confirmed" && <p className="muted">{t("We emailed you the details and this link, in case you need to cancel.")}</p>}
      </div>
      {b.status === "cancelled" ? <p className="badge bad msg" role="status">{t("This appointment was cancelled.")}</p> : b.past ? null : (
        <details><summary>{t("I can't make it")}</summary>
          <div className="card"><Form action={cancelAction} submit={t("Cancel the appointment")}><input type="hidden" name="token" value={token} /></Form></div>
        </details>
      )}
    </main>
  );
}
