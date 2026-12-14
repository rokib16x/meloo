import { listResources } from "@modules/appointments/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { AddDialog, EditDialog, RowMenu } from "@/app/ui/kit/dialogs";
import { saveResourceAction, setResourceActiveAction } from "../actions";

export const dynamic = "force-dynamic";

/** What can be booked instead of a person: tables, courts, rooms, each with how many people it takes. */
export default async function Resources({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  const { archived } = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const [rows, canEdit] = await orNotFound(Promise.all([listResources(s, archived === "1"), userCan(s, "appointments.type", "write")]));
  const form = (r?: { id: string; name: string; capacity: number }) => (
    <Form action={saveResourceAction} submit={r ? t("Save") : t("Add")}>
      {r && <input type="hidden" name="id" value={r.id} />}
      <label>{t("Name")}<input name="name" required maxLength={100} defaultValue={r?.name ?? ""} placeholder={t("e.g. Table 4")} /></label>
      <label>{t("Capacity (people)")}<input name="capacity" type="number" min={1} max={1000} required defaultValue={r?.capacity ?? 2} /></label>
    </Form>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Appointments"), href: "/appointments" }, { label: t("Resources") }]}
        actions={canEdit ? <AddDialog title={t("New resource")} trigger={t("New")} where="inline">{form()}</AddDialog> : undefined}>
        <p className="toolbar">
          <a href="/appointments/resources" className={`chip${archived === "1" ? "" : " on"}`}>{t("Active")}</a>
          <a href="/appointments/resources?archived=1" className={`chip${archived === "1" ? " on" : ""}`}>{t("All")}</a>
        </p>
      </ControlPanel>
      <p className="muted">{t("A kind of appointment booked on resources gives each booking the smallest free one with room for the party.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Name")}</th><th className="num">{t("Capacity")}</th><th className="num">{t("Kinds")}</th><th className="num">{t("Upcoming bookings")}</th><th>{t("Status")}</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td><b>{r.name}</b></td><td className="num">{r.capacity}</td><td className="num">{r.kinds}</td>
              <td className="num">{r.upcoming}</td>
              <td><span className={`badge ${r.is_active ? "ok" : ""}`}>{r.is_active ? t("Active") : t("Archived")}</span></td>
              <td>{canEdit && (
                <RowMenu>
                  <EditDialog title={r.name} label={t("Edit")}>{form(r)}</EditDialog>
                  <Form action={setResourceActiveAction} submit={r.is_active ? t("Archive") : t("Restore")} className="" tone="ghost"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="active" value={r.is_active ? "0" : "1"} /></Form>
                </RowMenu>
              )}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("No resources yet. Add the tables, courts or rooms people book.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
