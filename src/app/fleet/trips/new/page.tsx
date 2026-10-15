import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listVehicles } from "@modules/fleet/service";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { userCan } from "../../../ui/can";
import { TripForm } from "../../trip-form";

export const dynamic = "force-dynamic";

export default async function NewTrip() {
  const s = await requireSession();
  if (!(await userCan(s, "fleet.trip", "create"))) notFound();
  const [vans, { rows: clients }, { rows: people }, outlets] = await Promise.all([listVehicles(s), listParties(s, { role: "customer", pageSize: 300 }), listParties(s, { role: "supplier", pageSize: 300 }), outletChoices(s, catalogue, "fleet.trip", "create")]);
  return (
    <main style={{ maxWidth: 720 }}>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/fleet/trips">← Trips</Link></nav>
      <h1>Plan a trip</h1>
      <div className="card"><TripForm vans={vans} clients={clients} people={people} outlets={outlets} /></div>
    </main>
  );
}
