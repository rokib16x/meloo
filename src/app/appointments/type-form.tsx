import type { ApptType, Person, Resource } from "@modules/appointments/service";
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
export async function TypeForm({ k, people, resources }: { k: ApptType; people: Person[]; resources: Resource[] }) {
  const t = await getT();
  const days = [t("Sun"), t("Mon"), t("Tue"), t("Wed"), t("Thu"), t("Fri"), t("Sat")];
  const order = [1, 2, 3, 4, 5, 6, 0];
  const staff = new Set(k.staff.map((s) => s.id));
  const picked = new Set(k.resources.map((r) => r.id));
  // Custom times: the ones kept, then empty rows to add more (saving again gives more rows).
  const slotRows = [...k.slots, ...Array.from({ length: Math.max(3, 6 - k.slots.length) }, () => ({ starts_at: "", ends_at: "" }))];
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
      <div className="appt-grid">
        <label>{t("What is booked")}<select name="bookOn" defaultValue={k.book_on}>
          <option value="staff">{t("A person (staff)")}</option><option value="resources">{t("A resource (table, court, room)")}</option>
        </select><small className="muted">{t("For resources, the first person ticked below is the contact; their calendar stays free.")}</small></label>
      </div>
      <fieldset className="appt-staff"><legend>{t("Resources")}</legend>
        {resources.length === 0 && <span className="muted">{t("No resources yet. Add them under Configuration > Resources.")}</span>}
        {resources.map((r) => <label key={r.id} className="inline"><input type="checkbox" name="resourceIds" value={r.id} defaultChecked={picked.has(r.id)} /> {t("{name} ({n} people)", { name: r.name, n: r.capacity })}</label>)}
      </fieldset>
      <label className="inline"><input type="checkbox" name="manageCapacity" defaultChecked={k.manage_capacity} /> {t("Manage capacity: several bookings share a resource until it is full")}</label>
      <div className="appt-grid">
        <label>{t("Confirm by hand once this full (%)")}<input name="confirmOverPct" type="number" min={1} max={100} defaultValue={k.confirm_over_pct ?? ""} placeholder={t("Never")} /></label>
      </div>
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
      <div className="appt-grid">
        <label>{t("Schedule")}<select name="schedule" defaultValue={k.schedule}>
          <option value="weekly">{t("Every week")}</option><option value="custom">{t("Only the times listed")}</option>
        </select></label>
        <label>{t("From (optional)")}<input name="dateFrom" type="date" defaultValue={k.date_from ?? ""} /></label>
        <label>{t("Until (optional)")}<input name="dateTo" type="date" defaultValue={k.date_to ?? ""} /></label>
      </div>
      <fieldset><legend>{t("Times offered (only the times listed)")}</legend>
        <table className="data appt-hours"><tbody>
          {slotRows.map((x, n) => (
            <tr key={n}><td><input type="datetime-local" name={`slot-${n}-start`} defaultValue={x.starts_at} aria-label={t("Starts")} /> – <input type="datetime-local" name={`slot-${n}-end`} defaultValue={x.ends_at} aria-label={t("Ends")} /></td></tr>
          ))}
        </tbody></table>
        <small className="muted">{t("On the kind's clock. Past times are kept with their bookings and not shown here.")}</small>
      </fieldset>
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
      <div className="appt-grid">
        <label>{t("Guests the customer may add")}<input name="maxGuests" type="number" min={0} max={10} defaultValue={k.max_guests} /></label>
        <label>{t("Email a reminder, hours before")}<input name="reminderHours" type="number" min={1} max={168} defaultValue={k.reminder_hours ?? ""} placeholder={t("No reminder")} /></label>
      </div>
      <label className="inline"><input type="checkbox" name="askRating" defaultChecked={k.ask_rating} /> {t("Ask the customer for a rating afterwards")}</label>
      <label className="inline"><input type="checkbox" name="createLead" defaultChecked={k.create_lead} /> {t("Make a lead in the CRM for each booking")}</label>

      <h3 className="appt-sec">{t("Messages")}</h3>
      <label>{t("Introduction (shown on the booking page)")}<textarea name="intro" rows={3} maxLength={2000} defaultValue={k.intro ?? ""} /></label>
      <label>{t("Description")}<textarea name="description" rows={2} maxLength={1000} defaultValue={k.description ?? ""} /></label>
      <label>{t("Confirmation (shown and emailed once booked)")}<textarea name="confirmation" rows={3} maxLength={2000} defaultValue={k.confirmation ?? ""} /></label>
    </Form>
  );
}
