import { googleStatus } from "@modules/appointments/google";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { disconnectGoogleAction } from "../actions";

export const dynamic = "force-dynamic";

/** Configuration: connect the signed-in person's Google Calendar (Google returns here after asking). Kinds of appointment are set up on their own pages. */
export default async function CalendarConnection({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const { google: gr } = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const g = await googleStatus(s);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Appointments"), href: "/appointments" }, { label: t("Google Calendar") }]} />
      <div className="card" style={{ maxWidth: 620 }}>
        <h3>{t("Google Calendar")}</h3>
        {gr && <p className={gr === "ok" ? "ok" : "error"}>{gr === "ok" ? t("Google Calendar is connected.") : gr === "unset" ? t("Google Calendar isn't set up on this server.") : t("Google did not connect. Please try again.")}</p>}
        {!g.configured ? <p className="muted">{t("Google Calendar isn't set up on this server.")}</p> : g.connected ? (
          <>
            <p>{t("Your bookings are added to {email}, and times busy there are not offered.", { email: g.email ?? "Google" })}</p>
            {g.error && <p className="error">{g.error}</p>}
            <Form action={disconnectGoogleAction} submit={t("Disconnect")} className=""><span /></Form>
          </>
        ) : (
          <>
            <p className="muted">{t("Connect your Google Calendar so bookings land on it and your busy times are respected.")}</p>
            <a className="btn" href="/api/google/connect">{t("Connect Google Calendar")}</a>
          </>
        )}
        <p className="muted small">{t("Each person who takes appointments connects their own calendar here.")}</p>
      </div>
    </main>
  );
}
