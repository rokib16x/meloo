import { departureReasons } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../../ui/can";
import { deleteDepartureReasonAction, saveDepartureReasonAction } from "../../actions";
import { ConfigList } from "../config-list";

export const dynamic = "force-dynamic";

export default async function DepartureReasons() {
  const s = await requireSession();
  const t = await getT();
  const [rows, canEdit] = await orNotFound(Promise.all([departureReasons.list(s), userCan(s, "hr.departure_reason", "create")]));
  const field = (name = "") => <label>{t("Name")}<input name="name" required defaultValue={name} /></label>;
  return (
    <ConfigList
      title={t("Departure reasons")} hint={t("Why people leave. Chosen when you mark someone as left.")} columns={[t("Name")]} canEdit={canEdit}
      rows={rows.map((r) => ({ id: r.id, cells: [<b key="n">{r.name}</b>], editFields: field(r.name), people: r.people }))}
      saveAction={saveDepartureReasonAction} deleteAction={deleteDepartureReasonAction} addFields={field()} addLabel={t("Add a reason")}
    />
  );
}
