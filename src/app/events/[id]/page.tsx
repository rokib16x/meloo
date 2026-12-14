import { notFound } from "next/navigation";
import { getEvent, listRegistrations, publicPath } from "@modules/events/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { StatButtons } from "../../ui/kit/stat-buttons";
import { cancelRegistrationAction, checkInAction, deleteEventAction, openRegistrationAction, updateEventAction } from "../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const e = await getEvent(s, id).catch(() => notFound());
  const [regs, canWrite, canDelete] = await Promise.all([listRegistrations(s, id), userCan(s, "events.event", "write"), userCan(s, "events.event", "delete")]);
  const base = (process.env.MELOO_BASE_URL ?? "http://localhost:3001").replace(/\/+$/, "");
  const idField = <input type="hidden" name="id" value={e.id} />;
  const local = (iso: string) => new Date(iso).toISOString().slice(0, 16);
  const label = { registered: t("Registered"), attended: t("Attended"), cancelled: t("Cancelled") };
  const tone = { registered: "info", attended: "ok", cancelled: "bad" };
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Events"), href: "/events" }, { label: e.name }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canWrite && <Form action={openRegistrationAction} submit={e.registration_open ? t("Close registration") : t("Open registration")} className="" tone="ghost">{idField}<input type="hidden" name="open" value={e.registration_open ? "no" : "yes"} /></Form>}
          {canDelete && <RowMenu><Form action={deleteEventAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
        </div>{e.registration_open ? <span className="badge ok">{t("Open")}</span> : <span className="badge">{t("Closed")}</span>}</div>
      </ControlPanel>
      <StatButtons always stats={[{ label: t("Registered"), count: e.capacity ? `${e.registered} / ${e.capacity}` : e.registered, href: "#" }, { label: t("Attended"), count: e.attended, href: "#" }]} />
      <p className="lead">{local(e.starts_at)} → {local(e.ends_at)}{e.location ? ` · ${e.location}` : ""}</p>
      {e.registration_open && <p className="lead">{t("People register at:")} <code>{base}{publicPath(e.tenantId, e.public_token)}</code></p>}
      {canWrite && (
        <>
          <h2>{t("Check in")}</h2>
          <div className="card"><Form action={checkInAction} submit={t("Check in")} className="inline-row">{idField}<input name="code" placeholder={t("Ticket code")} aria-label={t("Ticket code")} autoComplete="off" autoFocus style={{ textTransform: "uppercase" }} /></Form></div>
        </>
      )}
      <h2>{t("People")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Name")}</th><th>{t("Email")}</th><th>{t("Ticket")}</th><th>{t("Status")}</th><th /></tr></thead>
        <tbody>
          {regs.map((r) => <tr key={r.id}><td>{r.name}</td><td>{r.email}</td><td className="mono">{r.ticket_code}</td><td><span className={`badge ${tone[r.status]}`}>{label[r.status]}</span></td><td>{canWrite && r.status === "registered" && <Form action={cancelRegistrationAction} submit={t("Cancel registration")} className="" tone="ghost"><input type="hidden" name="registrationId" value={r.id} /></Form>}</td></tr>)}
          {regs.length === 0 && <tr><td colSpan={5} className="muted">{t("Nobody has registered yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canWrite && (
        <>
          <h2>{t("Details")}</h2>
          <div className="card"><Form action={updateEventAction} submit={t("Save")}>{idField}
            <label>{t("Name")}<input name="name" required maxLength={160} defaultValue={e.name} /></label>
            <label>{t("Starts")}<input type="datetime-local" name="startsAt" required defaultValue={local(e.starts_at)} /></label>
            <label>{t("Ends")}<input type="datetime-local" name="endsAt" required defaultValue={local(e.ends_at)} /></label>
            <label>{t("Location")}<input name="location" maxLength={200} defaultValue={e.location ?? ""} /></label>
            <label>{t("Places (empty for no limit)")}<input name="capacity" type="number" min={1} defaultValue={e.capacity ?? ""} /></label>
            <label>{t("Description")}<textarea name="description" rows={3} maxLength={4000} defaultValue={e.description ?? ""} /></label>
          </Form></div>
        </>
      )}
    </main>
  );
}
