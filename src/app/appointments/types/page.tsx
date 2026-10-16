import { listTypes, type ApptType } from "@modules/appointments/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { withTenant } from "@/platform/db/tx";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deleteTypeAction, saveTypeAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function TypesPage() {
  const s = await requireSession();
  const t = await getT();
  const [types, canEdit] = await orNotFound(Promise.all([listTypes(s, true), userCan(s, "appointments.type", "write")]));
  const people = canEdit ? await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT id, name FROM app_user WHERE is_active ORDER BY name")).rows as { id: string; name: string }[]) : [];
  const days = [t("Sun"), t("Mon"), t("Tue"), t("Wed"), t("Thu"), t("Fri"), t("Sat")];
  const form = (k?: ApptType) => (
    <Form action={saveTypeAction} submit={k ? t("Save") : t("Add a kind of appointment")}>
      {k && <input type="hidden" name="id" value={k.id} />}
      <label>{t("Name")}<input name="name" required maxLength={100} defaultValue={k?.name ?? ""} /></label>
      <label>{t("Web address (last part)")}<input name="slug" required maxLength={60} pattern="[a-z0-9][a-z0-9\-]*" defaultValue={k?.slug ?? ""} /></label>
      <label>{t("Takes the appointments")}<select name="staffId" defaultValue={k?.staff_id ?? ""}>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>{t("Length (minutes)")}<input name="durationMinutes" type="number" min={5} max={480} required defaultValue={k?.duration_minutes ?? 30} /></label>
      <label>{t("Free time after each (minutes)")}<input name="bufferMinutes" type="number" min={0} max={240} defaultValue={k?.buffer_minutes ?? 0} /></label>
      <label>{t("Earliest booking, hours before")}<input name="minNoticeHours" type="number" min={0} max={720} defaultValue={k?.min_notice_hours ?? 4} /></label>
      <label>{t("Furthest booking, days ahead")}<input name="maxDaysAhead" type="number" min={1} max={365} defaultValue={k?.max_days_ahead ?? 30} /></label>
      <label>{t("Time zone")}<input name="timezone" defaultValue={k?.timezone ?? "Asia/Dhaka"} /></label>
      <label>{t("Where")}<input name="location" maxLength={200} defaultValue={k?.location ?? ""} /></label>
      <label>{t("About it")}<textarea name="description" rows={2} maxLength={1000} defaultValue={k?.description ?? ""} /></label>
      <fieldset><legend>{t("Weekly hours (two windows a day at most)")}</legend>
        <table className="data"><tbody>
          {days.map((d, wd) => {
            const mine = (k?.hours ?? []).filter((h) => h.weekday === wd);
            return (
              <tr key={wd}><td>{d}</td>{[0, 1].map((n) => <td key={n}><input type="time" name={`h-${wd}-${n}-start`} defaultValue={mine[n]?.start ?? ""} aria-label={`${d} ${t("from")}`} /> – <input type="time" name={`h-${wd}-${n}-end`} defaultValue={mine[n]?.end ?? ""} aria-label={`${d} ${t("to")}`} /></td>)}</tr>
            );
          })}
        </tbody></table>
      </fieldset>
      {k && <label className="inline"><input type="checkbox" name="isActive" defaultChecked={k.is_active} /> {t("Open for booking")}</label>}
    </Form>
  );
  return (
    <main style={{ maxWidth: 820 }}>
      <ControlPanel crumbs={[{ label: t("Appointments"), href: "/appointments" }, { label: t("Kinds of appointment") }]} />
      {types.map((k) => (
        <details className="card" key={k.id} style={{ marginBottom: 12 }}>
          <summary><b>{k.name}</b> · {k.staff_name} · {k.duration_minutes} {t("min")}{!k.is_active ? ` · ${t("closed")}` : ""}</summary>
          {canEdit ? <>{form(k)}<Form action={deleteTypeAction} submit={t("Delete")} className=""><input type="hidden" name="id" value={k.id} /></Form></> : null}
        </details>
      ))}
      {canEdit && <div className="card">{form()}</div>}
    </main>
  );
}
