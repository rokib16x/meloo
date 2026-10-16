import { listBookings, listTypes } from "@modules/appointments/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { cancelBookingAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function AppointmentsPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const upcoming = sp.all !== "1";
  const [rows, types, canCancel] = await orNotFound(Promise.all([listBookings(s, { upcoming }), listTypes(s), userCan(s, "appointments.booking", "write")]));
  const base = process.env.MELOO_BASE_URL ?? "http://localhost:3001";
  const when = (iso: string) => new Date(iso).toISOString().slice(0, 16).replace("T", " ") + " UTC";
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Appointments") }]}>
        <p className="toolbar">
          <a href="/appointments" className={`chip${upcoming ? " on" : ""}`}>{t("Upcoming")}</a>
          <a href="/appointments?all=1" className={`chip${upcoming ? "" : " on"}`}>{t("All bookings")}</a>
        </p>
      </ControlPanel>
      {types.length > 0 && (
        <div className="card" style={{ marginBottom: 12 }}>
          <h3>{t("Booking pages")}</h3>
          <ul>{types.map((k) => <li key={k.id}>{k.name} · {k.staff_name}: <code>{base}/book/&lt;{t("company")}&gt;/{k.slug}</code></li>)}</ul>
        </div>
      )}
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("When")}</th><th>{t("Kind")}</th><th>{t("With")}</th><th>{t("Who booked")}</th><th>{t("Contact")}</th><th>{t("Status")}</th><th /></tr></thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id}>
              <td>{when(b.starts_at)}</td><td>{b.type_name}</td><td>{b.staff_name}</td><td>{b.name}{b.note ? <div className="muted">{b.note}</div> : null}</td><td>{b.email}{b.phone ? ` · ${b.phone}` : ""}</td>
              <td><span className={`badge ${b.status === "confirmed" ? "ok" : "bad"}`}>{b.status === "confirmed" ? t("Confirmed") : t("Cancelled")}</span></td>
              <td>{canCancel && b.status === "confirmed" && <Form action={cancelBookingAction} submit={t("Cancel")} className=""><input type="hidden" name="id" value={b.id} /></Form>}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={7} className="muted">{t("No bookings yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
