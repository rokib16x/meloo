import { listClosings } from "@modules/appointments/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { addClosingAction, deleteClosingAction } from "../actions";

export const dynamic = "force-dynamic";

/** Days the company takes no appointments at all (public holidays, a closed office). Bookings already made are not touched. */
export default async function ClosingDays({ searchParams }: { searchParams: Promise<{ past?: string }> }) {
  const { past } = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const [rows, canEdit] = await orNotFound(Promise.all([listClosings(s, { past: past === "1" }), userCan(s, "appointments.type", "write")]));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Appointments"), href: "/appointments" }, { label: t("Closing days") }]}>
        <p className="toolbar">
          <a href="/appointments/closing" className={`chip${past === "1" ? "" : " on"}`}>{t("Coming up")}</a>
          <a href="/appointments/closing?past=1" className={`chip${past === "1" ? " on" : ""}`}>{t("All")}</a>
        </p>
      </ControlPanel>
      <p className="muted">{t("No appointment can be booked on these days. Bookings already made stay as they are.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("From")}</th><th>{t("To")}</th><th>{t("Reason")}</th><th /></tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}>
              <td className="num">{c.date_from}</td><td className="num">{c.date_to}</td><td>{c.reason}</td>
              <td>{canEdit && <Form action={deleteClosingAction} submit={t("Delete")} className="" tone="ghost"><input type="hidden" name="id" value={c.id} /></Form>}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={4} className="muted">{t("No closing days.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ marginTop: 12, maxWidth: 520 }}>
          <h3>{t("Add closing days")}</h3>
          <Form action={addClosingAction} submit={t("Add")}>
            <label>{t("From")}<input type="date" name="dateFrom" required /></label>
            <label>{t("To (leave empty for one day)")}<input type="date" name="dateTo" /></label>
            <label>{t("Reason")}<input name="reason" required maxLength={200} placeholder={t("e.g. Eid holiday")} /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
