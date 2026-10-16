import { getT } from "@/i18n/server";
import type { EventView } from "@modules/calendar/service";
import { Form } from "../ui/form";
import type { Result } from "../ui/result";

/** One form for a new meeting and for changing one. Times are shown and entered on the calendar's own clock. */
export async function EventForm({ action, event, colleagues, me, submit, defaults }: {
  action: (prev: Result, form: FormData) => Promise<Result>;
  event?: EventView;
  colleagues: { id: string; name: string }[];
  me: string;
  submit: string;
  defaults?: { date?: string; entity?: string; recordId?: string };
}) {
  const t = await getT();
  const local = (iso: string | undefined, fallback: string) => (iso ? new Date(iso).toISOString().slice(0, 16) : fallback);
  const day = defaults?.date ?? new Date().toISOString().slice(0, 10);
  const invited = new Set(event?.attendees.map((a) => a.user_id) ?? []);
  return (
    <Form action={action} submit={submit}>
      {event && <input type="hidden" name="id" value={event.id} />}
      {defaults?.entity && <><input type="hidden" name="entity" value={defaults.entity} /><input type="hidden" name="recordId" value={defaults.recordId ?? ""} /></>}
      <label>{t("Title")}<input name="title" required maxLength={160} defaultValue={event?.title ?? ""} /></label>
      <label>{t("Starts")}<input type="datetime-local" name="startsAt" required defaultValue={local(event?.starts_at, `${day}T09:00`)} /></label>
      <label>{t("Ends")}<input type="datetime-local" name="endsAt" required defaultValue={local(event?.ends_at, `${day}T10:00`)} /></label>
      <label className="inline"><input type="checkbox" name="allDay" defaultChecked={event?.all_day} /> {t("All day")}</label>
      <label>{t("Location")}<input name="location" maxLength={200} defaultValue={event?.location ?? ""} /></label>
      <label>{t("Description")}<textarea name="description" rows={3} maxLength={2000} defaultValue={event?.description ?? ""} /></label>
      <label>{t("Who can see it")}<select name="visibility" defaultValue={event?.visibility ?? "everyone"}><option value="everyone">{t("Everyone with the calendar")}</option><option value="private">{t("Only the people invited")}</option></select></label>
      <label>{t("Remind people")}<select name="reminderMinutes" defaultValue={event?.reminder_minutes ? String(event.reminder_minutes) : ""}><option value="">{t("No reminder")}</option><option value="15">{t("15 minutes before")}</option><option value="60">{t("1 hour before")}</option><option value="1440">{t("1 day before")}</option></select></label>
      {!event && (
        <fieldset><legend>{t("Repeat")}</legend>
          <label>{t("Repeats")}<select name="repeat" defaultValue=""><option value="">{t("Does not repeat")}</option><option value="daily">{t("Every day")}</option><option value="weekly">{t("Every week")}</option><option value="biweekly">{t("Every two weeks")}</option><option value="monthly">{t("Every month")}</option></select></label>
          <label>{t("Until (last day)")}<input type="date" name="repeatUntil" /></label>
          <label>{t("or after this many meetings")}<input type="number" name="repeatCount" min={2} max={60} /></label>
        </fieldset>
      )}
      {event?.series_id && (
        <label>{t("Apply the change to")}<select name="scope" defaultValue="one"><option value="one">{t("This meeting only")}</option><option value="following">{t("This and the following meetings")}</option></select></label>
      )}
      <fieldset><legend>{t("Invite")}</legend>
        {colleagues.filter((c) => c.id !== me).map((c) => <label key={c.id} className="inline"><input type="checkbox" name="attendeeIds" value={c.id} defaultChecked={invited.has(c.id)} /> {c.name}</label>)}
      </fieldset>
    </Form>
  );
}
