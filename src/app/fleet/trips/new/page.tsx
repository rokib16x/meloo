import Link from "next/link";
import { notFound } from "next/navigation";
import { catalogue } from "@modules/index";
import { listVehicles } from "@modules/fleet/service";
import { listParties } from "@modules/contacts/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { outletChoices } from "@/platform/org/outlets";
import { userCan } from "../../../ui/can";
import { TripForm } from "../../trip-form";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function NewTrip() {
  const s = await requireSession();
  const t = await getT();
  if (!(await userCan(s, "fleet.trip", "create"))) notFound();
  const [vans, { rows: clients }, { rows: people }, outlets] = await Promise.all([listVehicles(s), listParties(s, { role: "customer", pageSize: 300 }), listParties(s, { role: "supplier", pageSize: 300 }), outletChoices(s, catalogue, "fleet.trip", "create")]);
  return (
    <main>
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/fleet/trips">{t("← Trips")}</Link></nav>
      <ControlPanel crumbs={[{ label: t("Plan a trip") }]} />
      <div className="card"><TripForm vans={vans} clients={clients} people={people} outlets={outlets} /></div>
    </main>
  );
}
