import Link from "next/link";
import { listTrips } from "@modules/fleet/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function TripsPage() {
  const s = await requireSession();
  const t = await getT();
  const { rows } = await orNotFound(listTrips(s, { pageSize: 100 }));
  const canAdd = await userCan(s, "fleet.trip", "create");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Trips") }]} />
      {canAdd && <p><Link className="btn" href="/fleet/trips/new">{t("Plan a trip")}</Link></p>}
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Trip")}</th><th>{t("Date")}</th><th>{t("Van")}</th><th>{t("Client")}</th><th>{t("Route")}</th><th style={{ textAlign: "right" }}>{t("Price")}</th><th style={{ textAlign: "right" }}>{t("Costs")}</th><th style={{ textAlign: "right" }}>{t("Crew")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}><td><Link href={`/fleet/trips/${r.id}`}>{r.number ?? t("Draft")}</Link></td><td>{r.trip_date}</td><td>{r.reg_no}</td><td>{r.client_name}</td><td>{r.route}</td>
              <td className="num" style={{ textAlign: "right" }}>{r.price}</td><td className="num" style={{ textAlign: "right" }}>{r.cost_total}</td><td className="num" style={{ textAlign: "right" }}>{r.crew_total}</td>
              <td><span className={`badge ${r.status === "done" ? "ok" : "info"}`}>{r.status === "done" ? t("Done") : t("Planned")}</span></td></tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={9} className="muted">{t("No trips yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
