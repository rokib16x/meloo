import { listLinks, listTypes } from "@modules/appointments/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { AddDialog } from "@/app/ui/kit/dialogs";
import { createOneOffLinkAction, deleteShareLinkAction } from "../actions";
import { CopyLink } from "../copy-link";
import { bookingBase } from "../links";

export const dynamic = "force-dynamic";

/**
 * Links people shared: a kind with one person preselected, or a one-off link offering a few chosen times. Shows how many bookings came through each.
 * "My links" by default.
 */
export default async function SharedLinks({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const all = (await searchParams).all === "1";
  const s = await requireSession();
  const t = await getT();
  const [rows, kinds, canEdit, base] = await orNotFound(Promise.all([listLinks(s, { mine: !all }), listTypes(s), userCan(s, "appointments.type", "write"), bookingBase(s.tenantId)]));
  // One-off links can be made from kinds booked with a person that this person takes (managers: any).
  const offer = kinds.filter((k) => k.book_on === "staff" && (canEdit || k.staff.some((p) => p.id === s.userId)));
  const people = [...new Map(offer.flatMap((k) => k.staff).filter((p) => canEdit || p.id === s.userId).map((p) => [p.id, p])).values()];
  const url = (code: string) => `${base}/l/${code}`;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Appointments"), href: "/appointments" }, { label: t("Shared links") }]}
        actions={offer.length > 0 ? (
          <AddDialog title={t("New one-off link")} trigger={t("New one-off link")} where="inline">
            <p className="muted small">{t("Offer a few chosen times to one customer. The link is kept off the booking board, and each time disappears once it is booked.")}</p>
            <Form action={createOneOffLinkAction} submit={t("Make the link")}>
              <label>{t("Appointment")}<select name="typeId">{offer.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
              <label>{t("With")}<select name="staffId" defaultValue={s.userId}>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <fieldset><legend>{t("Times to offer")}</legend>
                {[0, 1, 2, 3].map((n) => (
                  <p key={n} className="toolbar" style={{ margin: "4px 0" }}>
                    <input type="datetime-local" name={`slot-${n}-start`} aria-label={t("Starts")} required={n === 0} /> – <input type="datetime-local" name={`slot-${n}-end`} aria-label={t("Ends")} required={n === 0} />
                  </p>
                ))}
              </fieldset>
            </Form>
          </AddDialog>
        ) : undefined}>
        <p className="toolbar">
          <a href="/appointments/links" className={`chip${all ? "" : " on"}`}>{t("My links")}</a>
          <a href="/appointments/links?all=1" className={`chip${all ? " on" : ""}`}>{t("All")}</a>
        </p>
      </ControlPanel>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Appointment")}</th><th>{t("With")}</th><th>{t("Times")}</th><th>{t("Link")}</th><th className="num">{t("Bookings")}</th><th>{t("Made by")}</th><th /></tr></thead>
        <tbody>
          {rows.map((l) => (
            <tr key={l.id}>
              <td><b>{l.type_name}</b>{l.one_off && <> <span className="badge">{t("One-off")}</span></>}</td>
              <td>{l.staff_name ?? t("Anyone")}</td>
              <td className="small">{l.one_off ? (l.slots.length ? l.slots.map((x) => x.starts_at.replace("T", " ")).join(", ") : <span className="muted">{t("No times left")}</span>) : <span className="muted">{t("The kind's hours")}</span>}</td>
              <td><code className="small">{url(l.code)}</code> <CopyLink url={url(l.code)} /></td>
              <td className="num">{l.bookings}</td>
              <td>{l.created_by_name}<br /><small className="muted">{l.created_at.slice(0, 10)}</small></td>
              <td>{(canEdit || l.created_by === s.userId) && <Form action={deleteShareLinkAction} submit={t("Delete")} className="" tone="ghost" confirm={t("Delete this link? It stops working; bookings made through it stay.")}><input type="hidden" name="id" value={l.id} /></Form>}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={7} className="muted">{t("No shared links yet. Use Share on an appointment, or make a one-off link with a few chosen times.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
