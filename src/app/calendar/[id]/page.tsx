import { notFound } from "next/navigation";
import { getEvent, listColleagues } from "@modules/calendar/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deleteEventAction, respondAction, updateEventAction } from "../actions";
import { EventForm } from "../event-form";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function MeetingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ busy?: string }> }) {
  const { id } = await params;
  const { busy } = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const ev = await getEvent(s, id).catch(() => notFound());
  const colleagues = await listColleagues(s);
  const mine = ev.attendees.find((a) => a.user_id === s.userId);
  const organiser = ev.organizer_id === s.userId;
  const label = { invited: t("Invited"), accepted: t("Accepted"), declined: t("Declined"), tentative: t("Maybe") };
  const tone = { invited: "info", accepted: "ok", declined: "bad", tentative: "warn" };
  const fmt = (iso: string) => new Date(iso).toISOString().slice(0, ev.all_day ? 10 : 16).replace("T", " ");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Calendar"), href: "/calendar" }, { label: ev.title }]} />
      {busy && <p className="note">{t("Already busy then: {names}", { names: busy })}</p>}
      <p className="lead">{fmt(ev.starts_at)} → {fmt(ev.ends_at)}{ev.location ? ` · ${ev.location}` : ""} · {t("organised by {name}", { name: ev.organizer_name })}{ev.visibility === "private" ? ` · ${t("private")}` : ""}</p>
      {ev.description && <p>{ev.description}</p>}
      <h2>{t("Attendees")}</h2>
      <ul className="plain">{ev.attendees.map((a) => <li key={a.user_id}>{a.name} <span className={`badge ${tone[a.status]}`}>{label[a.status]}</span></li>)}</ul>
      {mine && !organiser && (
        <div className="toolbar">
          {(["accepted", "tentative", "declined"] as const).map((st) => (
            <Form key={st} action={respondAction} submit={st === "accepted" ? t("Accept") : st === "declined" ? t("Decline") : t("Maybe")} className=""><input type="hidden" name="id" value={ev.id} /><input type="hidden" name="status" value={st} /></Form>
          ))}
        </div>
      )}
      {organiser && (
        <>
          <h2>{t("Change this meeting")}</h2>
          <div className="card"><EventForm action={updateEventAction} event={ev} colleagues={colleagues} me={s.userId} submit={t("Save")} /></div>
          <RowMenu><Form action={deleteEventAction} submit={t("Delete meeting")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={ev.id} />{ev.series_id && <select name="scope" defaultValue="one" aria-label={t("Delete")}><option value="one">{t("This meeting only")}</option><option value="following">{t("This and the following meetings")}</option></select>}</Form></RowMenu>
        </>
      )}
    </main>
  );
}
