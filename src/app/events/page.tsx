import Link from "next/link";
import { listEvents } from "@modules/events/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { createEventAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function EventsPage() {
  const s = await requireSession();
  const t = await getT();
  const [rows, canAdd] = await orNotFound(Promise.all([listEvents(s), userCan(s, "events.event", "create")]));
  const day = new Date().toISOString().slice(0, 10);
  const right = { textAlign: "right" } as const;
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Events") }]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Event")}</th><th>{t("When")}</th><th>{t("Where")}</th><th style={right}>{t("Registered")}</th><th style={right}>{t("Attended")}</th><th>{t("Registration")}</th></tr></thead>
        <tbody>
          {rows.map((e) => <tr key={e.id}><td><Link href={`/events/${e.id}`}>{e.name}</Link></td><td>{e.starts_at.slice(0, 16)}</td><td>{e.location}</td><td className="num" style={right}>{e.registered}{e.capacity ? ` / ${e.capacity}` : ""}</td><td className="num" style={right}>{e.attended}</td><td>{e.registration_open ? <span className="badge ok">{t("Open")}</span> : <span className="badge">{t("Closed")}</span>}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("No events yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canAdd && <div className="card"><h3>{t("New event")}</h3><Form action={createEventAction} submit={t("Create event")}>
        <label>{t("Name")}<input name="name" required maxLength={160} /></label>
        <label>{t("Starts")}<input type="datetime-local" name="startsAt" required defaultValue={`${day}T09:00`} /></label>
        <label>{t("Ends")}<input type="datetime-local" name="endsAt" required defaultValue={`${day}T17:00`} /></label>
        <label>{t("Location")}<input name="location" maxLength={200} /></label>
        <label>{t("Places (empty for no limit)")}<input name="capacity" type="number" min={1} /></label>
        <label>{t("Description")}<textarea name="description" rows={3} maxLength={4000} /></label>
      </Form></div>}
    </main>
  );
}
