import type { ApptType, Person } from "@modules/appointments/service";
import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import { saveTypeAction } from "./actions";

/** The quick "New" dialog: what is needed to open a booking page. Weekly hours start as weekdays nine to five and are changed on the kind's page. */
export async function NewTypeForm({ people, me }: { people: Person[]; me: string }) {
  const t = await getT();
  return (
    <Form action={saveTypeAction} submit={t("Create")}>
      <label>{t("Name")}<input name="name" required maxLength={100} placeholder={t("e.g. Consultation")} /></label>
      <label>{t("Web address (last part)")}<input name="slug" required maxLength={60} pattern="[a-z0-9][a-z0-9\-]*" placeholder="consultation" /></label>
      <label>{t("Takes the appointments")}<select name="staffId" defaultValue={me}>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>{t("Length (minutes)")}<input name="durationMinutes" type="number" min={5} max={480} required defaultValue={30} /></label>
    </Form>
  );
}

/**
 * Everything about a kind of appointment, in the reference's order: the basics, then Availability (who, how they are assigned, weekly hours and
 * booking limits), Options (confirmation, cancelling, video link) and Messages shown to the visitor.
 */
export async function TypeForm({ k, people }: { k: ApptType; people: Person[] }) {
  const t = await getT();
  const days = [t("Sun"), t("Mon"), t("Tue"), t("Wed"), t("Thu"), t("Fri"), t("Sat")];
  const order = [1, 2, 3, 4, 5, 6, 0];
  const staff = new Set(k.staff.map((s) => s.id));
  return (
    <Form action={saveTypeAction} submit={t("Save")} className="form appt-form">
      <input type="hidden" name="id" value={k.id} /><input type="hidden" name="full" value="1" />
      <div className="appt-grid">
        <label>{t("Name")}<input name="name" required maxLength={100} defaultValue={k.name} /></label>
        <label>{t("Web address (last part)")}<input name="slug" required maxLength={60} pattern="[a-z0-9][a-z0-9\-]*" defaultValue={k.slug} /></label>
        <label>{t("Length (minutes)")}<input name="durationMinutes" type="number" min={5} max={480} required defaultValue={k.duration_minutes} /></label>
        <label>{t("Where")}<input name="location" maxLength={200} defaultValue={k.location ?? ""} placeholder={t("Address, room or online")} /></label>
      </div>
      <label className="inline"><input type="checkbox" name="isActive" defaultChecked={k.is_active} /> {t("Published: open for booking")}</label>

      <h3 className="appt-sec">{t("Availability")}</h3>
      <fieldset className="appt-staff"><legend>{t("Staff")}</legend>
        {people.map((p) => <label key={p.id} className="inline"><input type="checkbox" name="staffIds" value={p.id} defaultChecked={staff.has(p.id)} /> {p.name}</label>)}
      </fieldset>
      <div className="appt-grid">
        <label>{t("Assign")}<select name="assign" defaultValue={k.assign}>
          <option value="auto">{t("Automatically")}</option><option value="visitor">{t("By the visitor")}</option>
        </select><small className="muted">{t("Automatically gives each booking to the free person with the fewest that day.")}</small></label>
        <label>{t("Time zone")}<input name="timezone" defaultValue={k.timezone} /></label>
        <label>{t("Free time after each (minutes)")}<input name="bufferMinutes" type="number" min={0} max={240} defaultValue={k.buffer_minutes} /></label>
        <label>{t("Earliest booking, hours before")}<input name="minNoticeHours" type="number" min={0} max={720} defaultValue={k.min_notice_hours} /></label>
        <label>{t("Furthest booking, days ahead")}<input name="maxDaysAhead" type="number" min={1} max={365} defaultValue={k.max_days_ahead} /></label>
      </div>
      <fieldset><legend>{t("Weekly hours (two windows a day at most)")}</legend>
        <table className="data appt-hours"><tbody>
          {order.map((wd) => {
            const mine = k.hours.filter((h) => h.weekday === wd);
            return (
              <tr key={wd}><th scope="row">{days[wd]}</th>{[0, 1].map((n) => <td key={n}><input type="time" name={`h-${wd}-${n}-start`} defaultValue={mine[n]?.start ?? ""} aria-label={`${days[wd]} ${t("from")}`} /> – <input type="time" name={`h-${wd}-${n}-end`} defaultValue={mine[n]?.end ?? ""} aria-label={`${days[wd]} ${t("to")}`} /></td>)}</tr>
            );
          })}
        </tbody></table>
      </fieldset>

      <h3 className="appt-sec">{t("Options")}</h3>
      <label className="inline"><input type="checkbox" name="autoConfirm" defaultChecked={k.auto_confirm} /> {t("Confirm bookings automatically")}</label>
      <small className="muted">{t("When off, new bookings hold the time and wait in To confirm until someone confirms them.")}</small>
      <div className="appt-grid">
        <label>{t("Cancel online until, hours before")}<input name="minCancelHours" type="number" min={0} max={720} defaultValue={k.min_cancel_hours} /></label>
      </div>
      <label className="inline"><input type="checkbox" name="addMeet" defaultChecked={k.add_meet} /> {t("Add a Google Meet link to each booking")}</label>

      <h3 className="appt-sec">{t("Messages")}</h3>
      <label>{t("Introduction (shown on the booking page)")}<textarea name="intro" rows={3} maxLength={2000} defaultValue={k.intro ?? ""} /></label>
      <label>{t("Description")}<textarea name="description" rows={2} maxLength={1000} defaultValue={k.description ?? ""} /></label>
      <label>{t("Confirmation (shown and emailed once booked)")}<textarea name="confirmation" rows={3} maxLength={2000} defaultValue={k.confirmation ?? ""} /></label>
    </Form>
  );
}
