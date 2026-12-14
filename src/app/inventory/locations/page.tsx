import { listLocations } from "@modules/inventory/service";
import { listParties } from "@modules/contacts/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { listOutlets } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { addLocationAction, toggleLocationAction } from "../actions";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function LocationsPage() {
  const s = await requireSession();
  const t = await getT();
  const locations = (await orNotFound(listLocations(s))).filter((l) => l.kind === "internal");
  const canEdit = await userCan(s, "inventory.location", "create");
  const outlets = canEdit ? await listOutlets(s).catch(() => []) : [];
  const clients = canEdit ? (await listParties(s, { role: "customer", pageSize: 100 }).catch(() => ({ rows: [] }))).rows : [];
  const outletName = new Map(outlets.map((o) => [o.id, o.name]));
  const owner = new Map(clients.map((c) => [c.id, c.name]));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Locations") }]} />
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Name")}</th><th>{t("Outlet")}</th><th>{t("Owner")}</th><th>{t("Status")}</th><th /></tr></thead>
          <tbody>
            {locations.map((l) => (
              <tr key={l.id}>
                <td>{l.name}</td>
                <td>{outletName.get(l.outlet_id) ?? ""}</td>
                <td>{l.owner_party_id ? owner.get(l.owner_party_id) ?? t("Client") : t("Our own stock")}</td>
                <td>{l.is_active ? <span className="badge ok">{t("Active")}</span> : <span className="badge bad">{t("Off")}</span>}</td>
                <td>
                  {canEdit && (
                    <RowMenu><Form action={toggleLocationAction} submit={l.is_active ? t("Switch off") : t("Switch on")} className="" tone="ghost">
                      <input type="hidden" name="id" value={l.id} />
                      {!l.is_active && <input type="hidden" name="active" value="yes" />}
                    </Form></RowMenu>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <>
          <h2>{t("Add a location")}</h2>
          <AddDialog title={t("Add location")} trigger={t("New")} where="top">
            <Form action={addLocationAction} submit={t("Add location")}>
              <label>{t("Name")}<input name="name" required /></label>
              <label>
                {t("Outlet")}
                <select name="outletId">
                  {outlets.filter((o) => o.isActive).map((o) => (
                    <option key={o.id} value={o.id}>{"— ".repeat(o.depth)}{o.name}</option>
                  ))}
                </select>
              </label>
              <label>
                {t("Belongs to a client? (cold storage)")}
                <select name="ownerPartyId">
                  <option value="">{t("No, it's our own stock")}</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
            </Form>
          </AddDialog>
        </>
      )}
    </main>
  );
}
