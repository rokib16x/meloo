import Link from "next/link";
import { listLandedCosts } from "@modules/landed_cost/service";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../../ui/can";

export const dynamic = "force-dynamic";

export default async function CostsPage() {
  const s = await requireSession();
  const costs = await orNotFound(listLandedCosts(s));
  const canAdd = await userCan(s, "landed_cost.cost", "create");
  return (
    <main>
      <h1>Landed costs</h1>
      {canAdd && <p><Link className="btn" href="/imports/costs/new">New landed cost</Link></p>}
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Number</th><th>Date</th><th>Description</th><th>Spread by</th><th>Status</th><th style={{ textAlign: "right" }}>Total</th></tr></thead>
          <tbody>
            {costs.map((c) => (
              <tr key={c.id}><td><Link href={`/imports/costs/${c.id}`}>{c.number ?? "Draft"}</Link></td><td>{c.cost_date}</td><td>{c.description}</td><td>{c.method === "value" ? "value" : "quantity"}</td>
                <td><span className={`badge ${c.status === "posted" ? "ok" : "info"}`}>{c.status}</span></td><td className="num" style={{ textAlign: "right" }}>{c.total}</td></tr>
            ))}
            {costs.length === 0 && <tr><td colSpan={6} className="muted">None yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
