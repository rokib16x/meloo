import { listWorkCenters } from "@modules/manufacturing/routing";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deleteWorkCenterAction, saveWorkCenterAction } from "../actions";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function WorkCentersPage() {
  const s = await requireSession();
  const t = await getT();
  const [centers, canEdit] = await orNotFound(Promise.all([listWorkCenters(s, true), userCan(s, "manufacturing.work_center", "write")]));
  const cost = await userCan(s, "inventory.move", "view_cost");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Manufacturing orders"), href: "/manufacturing" }, { label: t("Work centers") }]} />
      <p className="lead">{t("A work centre is a machine or a station where a step of making a product is done. Bills of materials list their steps against work centres.")}</p>
      <ul className="plain">{centers.map((c) => (
        <li key={c.id}>
          {canEdit ? (
            <Form action={saveWorkCenterAction} submit={t("Save")} className="inline-row">
              <input type="hidden" name="id" value={c.id} /><input type="hidden" name="isActiveField" value="1" />
              <input name="name" defaultValue={c.name} required aria-label={t("Name")} /><input name="code" defaultValue={c.code ?? ""} placeholder={t("Code")} aria-label={t("Code")} style={{ width: 90 }} />
              {cost && <input name="costPerHour" defaultValue={c.cost_per_hour} aria-label={t("Cost of an hour")} style={{ width: 110 }} />}
              <label className="inline"><input type="checkbox" name="isActive" defaultChecked={c.is_active} /> {t("In use")}</label>
            </Form>
          ) : <span>{c.name} {c.code && <span className="muted">{c.code}</span>}</span>}
          {canEdit && <RowMenu><Form action={deleteWorkCenterAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={c.id} /></Form></RowMenu>}
        </li>
      ))}</ul>
      {centers.length === 0 && <p className="muted">{t("No work centres yet.")}</p>}
      {canEdit && <AddDialog title={t("Add a work centre")} trigger={t("New")} where="top"><Form action={saveWorkCenterAction} submit={t("Add a work centre")}>
        <label>{t("Name")}<input name="name" required /></label>
        <label>{t("Code")}<input name="code" /></label>
        {cost && <label>{t("Cost of an hour")}<input name="costPerHour" defaultValue="0" /></label>}
      </Form></AddDialog>}
    </main>
  );
}
