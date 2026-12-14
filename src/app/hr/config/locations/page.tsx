import { listWorkLocations } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../../ui/can";
import { deleteWorkLocationAction, saveWorkLocationAction } from "../../actions";
import { ConfigList } from "../config-list";

export const dynamic = "force-dynamic";

export default async function WorkLocations() {
  const s = await requireSession();
  const t = await getT();
  const [rows, canEdit] = await orNotFound(Promise.all([listWorkLocations(s), userCan(s, "hr.work_location", "create")]));
  const kind = { office: t("Office"), home: t("Home"), other: t("Other") };
  const fields = (l?: (typeof rows)[number]) => (
    <>
      <label>{t("Name")}<input name="name" required defaultValue={l?.name ?? ""} placeholder={t("e.g. Head office, Building 2, Remote")} /></label>
      <label>{t("Kind")}<select name="kind" defaultValue={l?.kind ?? "office"}><option value="office">{kind.office}</option><option value="home">{kind.home}</option><option value="other">{kind.other}</option></select></label>
      <label>{t("Address")}<input name="address" maxLength={300} defaultValue={l?.address ?? ""} /></label>
    </>
  );
  return (
    <ConfigList
      title={t("Work locations")} hint={t("Where people usually work. Pick one on an employee's Work tab.")} columns={[t("Name"), t("Kind"), t("Address")]} canEdit={canEdit}
      rows={rows.map((l) => ({ id: l.id, cells: [<b key="n">{l.name}</b>, kind[l.kind], <span key="a" className="muted">{l.address ?? ""}</span>], editFields: fields(l), people: l.people }))}
      saveAction={saveWorkLocationAction} deleteAction={deleteWorkLocationAction} addFields={fields()} addLabel={t("Add a location")}
    />
  );
}
