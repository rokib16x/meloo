import { listBookings, ratingSummary } from "@modules/appointments/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";

export const dynamic = "force-dynamic";

const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

/** What customers said after their appointments: the average per kind, how many of each star, and each rating with its comment. */
export default async function Ratings() {
  const s = await requireSession();
  const t = await getT();
  const [summary, rows] = await orNotFound(Promise.all([ratingSummary(s), listBookings(s, { rated: true, limit: 200 })]));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Appointments"), href: "/appointments" }, { label: t("Ratings") }]} />
      <p className="muted">{t("Kinds set to ask for a rating email the customer a link once the appointment is over.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Appointment")}</th><th className="num">{t("Ratings")}</th><th className="num">{t("Average")}</th>{[5, 4, 3, 2, 1].map((n) => <th key={n} className="num">{n} ★</th>)}</tr></thead>
        <tbody>
          {summary.map((r) => <tr key={r.type_id}><td>{r.type_name}</td><td className="num">{r.ratings}</td><td className="num">{r.average}</td>{[5, 4, 3, 2, 1].map((n) => <td key={n} className="num">{r.stars[n - 1]}</td>)}</tr>)}
          {summary.length === 0 && <tr><td colSpan={8} className="muted">{t("No ratings yet. Turn on \"Ask the customer for a rating afterwards\" on an appointment.")}</td></tr>}
        </tbody>
      </table></div>
      {rows.length > 0 && (
        <>
          <h2>{t("Latest ratings")}</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("When")}</th><th>{t("Customer")}</th><th>{t("Appointment")}</th><th>{t("Staff")}</th><th>{t("Rating")}</th><th>{t("Comment")}</th></tr></thead>
            <tbody>{rows.map((b) => <tr key={b.id}><td className="num">{b.local_day} {b.local_time}</td><td>{b.name}</td><td>{b.type_name}</td><td>{b.resource_name ?? b.staff_name}</td><td aria-label={`${b.rating}/5`}>{stars(b.rating!)}</td><td>{b.rating_note ?? ""}</td></tr>)}</tbody>
          </table></div>
        </>
      )}
    </main>
  );
}
