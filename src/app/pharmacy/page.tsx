import Link from "next/link";
import { listPrescriptions } from "@modules/pharmacy/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { orNotFound, userCan } from "../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const STATE = { active: "ok", expired: "warn", fulfilled: "info", void: "bad" } as const;

export default async function Prescriptions() {
  const s = await requireSession();
  const t = await getT();
  const list = await orNotFound(listPrescriptions(s, { limit: 100 }));
  const canNew = await userCan(s, "pharmacy.prescription", "create");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Prescriptions") }]} />
      {canNew && <div className="toolbar"><Link className="btn" href="/pharmacy/new">{t("Enter a prescription")}</Link></div>}
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Number")}</th><th>{t("Patient")}</th><th>{t("Prescriber")}</th><th>{t("Valid until")}</th><th>{t("Medicine")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.id}>
              <td><Link href={`/pharmacy/prescriptions/${r.id}`}>{r.number}</Link></td><td>{r.patient_name}</td><td>{r.prescriber_name}</td><td>{r.valid_until}</td>
              <td>{r.lines.map((l) => `${l.product_name} ${Number(l.qty_dispensed)}/${Number(l.qty_prescribed)}`).join(", ")}</td>
              <td><span className={`badge ${STATE[r.state]}`}>{r.state === "active" ? t("Active") : r.state === "expired" ? t("Expired") : r.state === "fulfilled" ? t("Fulfilled") : t("Cancelled")}</span></td>
            </tr>
          ))}
          {list.length === 0 && <tr><td colSpan={6} className="muted">{t("No prescriptions yet.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
