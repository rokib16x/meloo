import { listLocations } from "@modules/inventory/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { listOutlets } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { addLocationAction, toggleLocationAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function LocationsPage() {
  const s = await requireSession();
  const locations = (await orNotFound(listLocations(s))).filter((l) => l.kind === "internal");
  const canEdit = await userCan(s, "inventory.location", "create");
  const outlets = canEdit ? await listOutlets(s).catch(() => []) : [];
  const clients = canEdit ? (await listParties(s, { role: "customer", pageSize: 100 }).catch(() => ({ rows: [] }))).rows : [];
  const outletName = new Map(outlets.map((o) => [o.id, o.name]));
  const owner = new Map(clients.map((c) => [c.id, c.name]));
  return (
    <main>
      <h1>Locations</h1>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Name</th><th>Outlet</th><th>Owner</th><th>Status</th><th /></tr></thead>
          <tbody>
            {locations.map((l) => (
              <tr key={l.id}>
                <td>{l.name}</td>
                <td>{outletName.get(l.outlet_id) ?? ""}</td>
                <td>{l.owner_party_id ? owner.get(l.owner_party_id) ?? "Client" : "Our own stock"}</td>
                <td>{l.is_active ? <span className="badge ok">Active</span> : <span className="badge bad">Off</span>}</td>
                <td>
                  {canEdit && (
                    <Form action={toggleLocationAction} submit={l.is_active ? "Switch off" : "Switch on"} className="">
                      <input type="hidden" name="id" value={l.id} />
                      {!l.is_active && <input type="hidden" name="active" value="yes" />}
                    </Form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <>
          <h2>Add a location</h2>
          <div className="card" style={{ maxWidth: 480 }}>
            <Form action={addLocationAction} submit="Add location">
              <label>Name<input name="name" required /></label>
              <label>
                Outlet
                <select name="outletId">
                  {outlets.filter((o) => o.isActive).map((o) => (
                    <option key={o.id} value={o.id}>{"— ".repeat(o.depth)}{o.name}</option>
                  ))}
                </select>
              </label>
              <label>
                Belongs to a client? (cold storage)
                <select name="ownerPartyId">
                  <option value="">No, it&apos;s our own stock</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
            </Form>
          </div>
        </>
      )}
    </main>
  );
}
