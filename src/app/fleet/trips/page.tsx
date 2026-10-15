import Link from "next/link";
import { listTrips } from "@modules/fleet/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../../ui/can";

export const dynamic = "force-dynamic";

export default async function TripsPage() {
  const s = await requireSession();
  const { rows } = await orNotFound(listTrips(s, { pageSize: 100 }));
  const canAdd = await userCan(s, "fleet.trip", "create");
  return (
    <main>
      <h1>Trips</h1>
      {canAdd && <p><Link className="btn" href="/fleet/trips/new">Plan a trip</Link></p>}
      <div className="scroll"><table className="data">
        <thead><tr><th>Trip</th><th>Date</th><th>Van</th><th>Client</th><th>Route</th><th style={{ textAlign: "right" }}>Price</th><th style={{ textAlign: "right" }}>Costs</th><th style={{ textAlign: "right" }}>Crew</th><th>Status</th></tr></thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}><td><Link href={`/fleet/trips/${t.id}`}>{t.number ?? "Draft"}</Link></td><td>{t.trip_date}</td><td>{t.reg_no}</td><td>{t.client_name}</td><td>{t.route}</td>
              <td className="num" style={{ textAlign: "right" }}>{t.price}</td><td className="num" style={{ textAlign: "right" }}>{t.cost_total}</td><td className="num" style={{ textAlign: "right" }}>{t.crew_total}</td>
              <td><span className={`badge ${t.status === "done" ? "ok" : "info"}`}>{t.status}</span></td></tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={9} className="muted">No trips yet.</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
