import Link from "next/link";
import { listCounts } from "@modules/inventory/counts";
import { listLocations } from "@modules/inventory/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../../ui/can";
import { startCountAction } from "../actions";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Counts() {
  const s = await requireSession();
  const rows = await orNotFound(listCounts(s));
  const canStart = await userCan(s, "inventory.count", "create");
  const places = canStart ? (await listLocations(s)).filter((l) => l.kind === "internal" && l.is_active) : [];
  return (
    <main>
      <h1>Stock counts</h1>
      <p className="lead">Make a sheet for a place, count what is really there, then apply it. Stock is set to what you counted and the difference goes to stock adjustments.</p>
      {canStart && (
        <form action={startCountAction} className="toolbar">
          <select name="locationId" aria-label="Place">{places.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <button className="btn" type="submit">Start a count</button>
        </form>
      )}
      <div className="scroll"><table className="data">
        <thead><tr><th>Count</th><th>Where</th><th>Status</th><th style={right}>Counted</th><th style={right}>Differences</th></tr></thead>
        <tbody>
          {rows.map((c) => <tr key={c.id}><td><Link href={`/inventory/counts/${c.id}`}>{c.number}</Link></td><td>{c.location_name}</td><td><span className={`badge ${c.status === "applied" ? "ok" : c.status === "cancelled" ? "bad" : "info"}`}>{c.status}</span></td><td className="num" style={right}>{c.counted} of {c.lines}</td><td className="num" style={right}>{c.differences}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={5} className="muted">No counts yet.</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
