import Link from "next/link";
import { catalogue } from "@modules/index";
import { listContracts, listRooms } from "@modules/coldstorage/service";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../ui/form";
import { orNotFound, userCan } from "../ui/can";
import { addRoomAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function ColdHome() {
  const s = await requireSession();
  const [contracts, rooms] = await orNotFound(Promise.all([listContracts(s), listRooms(s)]));
  const canSign = await userCan(s, "coldstorage.contract", "bill");
  const canRoom = await userCan(s, "coldstorage.room", "create");
  const outlets = canRoom ? await outletChoices(s, catalogue, "coldstorage.room", "create") : [];
  return (
    <main>
      <h1>Cold storage</h1>
      {canSign && <p><Link className="btn" href="/coldstorage/new">New contract</Link></p>}
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Client</th><th>Room</th><th>Billing</th><th style={{ textAlign: "right" }}>Rent</th><th style={{ textAlign: "right" }}>Per kg/day</th><th style={{ textAlign: "right" }}>Held now (kg)</th><th>Status</th></tr></thead>
          <tbody>
            {contracts.map((c) => (
              <tr key={c.id}>
                <td><Link href={`/coldstorage/${c.id}`}>{c.client_name}</Link></td><td>{c.room_name}</td><td>{{ room: "By room", weight: "By weight", both: "Room and weight" }[c.mode]}</td>
                <td className="num" style={{ textAlign: "right" }}>{c.mode === "weight" ? "" : c.monthly_rent}</td><td className="num" style={{ textAlign: "right" }}>{c.mode === "room" ? "" : c.rate_per_kg_day}</td>
                <td className="num" style={{ textAlign: "right" }}>{c.kg_now}</td><td><span className={`badge ${c.status === "active" ? "ok" : "bad"}`}>{c.status}</span></td>
              </tr>
            ))}
            {contracts.length === 0 && <tr><td colSpan={7} className="muted">No contracts yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <h2>Rooms</h2>
      <div className="chips">{rooms.map((r) => <span className="chip" key={r.id}>{r.name}{r.capacity_kg ? ` · ${Number(r.capacity_kg)} kg` : ""}</span>)}</div>
      {canRoom && (
        <div className="card" style={{ maxWidth: 440, marginTop: 12 }}>
          <Form action={addRoomAction} submit="Add room">
            <label>Name<input name="name" required /></label>
            <label>Capacity (kg)<input name="capacityKg" inputMode="decimal" /></label>
            <label>Outlet<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          </Form>
        </div>
      )}
    </main>
  );
}
