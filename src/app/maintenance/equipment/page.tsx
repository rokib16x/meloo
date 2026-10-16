import Link from "next/link";
import { listEquipment } from "@modules/maintenance/service";
import { listUsers } from "@/platform/identity/admin";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { saveEquipmentAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function EquipmentPage() {
  const s = await requireSession();
  const t = await getT();
  const [rows, canAdd] = await orNotFound(Promise.all([listEquipment(s, true), userCan(s, "maintenance.equipment", "create")]));
  const people = canAdd ? (await listUsers(s).catch(() => [])).filter((u) => u.isActive) : [];
  const right = { textAlign: "right" } as const;
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Maintenance"), href: "/maintenance" }, { label: t("Equipment") }]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Equipment")}</th><th>{t("Category")}</th><th>{t("Where")}</th><th>{t("Responsible")}</th><th>{t("Warranty")}</th><th style={right}>{t("Open requests")}</th></tr></thead>
        <tbody>
          {rows.map((e) => <tr key={e.id}><td><Link href={`/maintenance/equipment/${e.id}`}>{e.name}</Link> {!e.is_active && <span className="badge">{t("Not in use")}</span>}</td><td>{e.category}</td><td>{e.place}</td><td>{e.responsible_name}</td><td>{e.warranty_until ? <span className={`badge ${e.under_warranty ? "ok" : ""}`}>{e.warranty_until}</span> : ""}</td><td className="num" style={right}>{e.open_requests || ""}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("No equipment yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canAdd && <div className="card"><h3>{t("Add equipment")}</h3><Form action={saveEquipmentAction} submit={t("Add")}>
        <label>{t("Name")}<input name="name" required maxLength={120} /></label>
        <label>{t("Serial number")}<input name="serial" maxLength={80} /></label>
        <label>{t("Category")}<input name="category" maxLength={60} /></label>
        <label>{t("Where")}<input name="place" maxLength={120} /></label>
        <label>{t("Responsible")}<select name="responsibleId"><option value="">—</option>{people.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <label>{t("Bought on")}<input name="purchasedOn" type="date" /></label>
        <label>{t("Warranty until")}<input name="warrantyUntil" type="date" /></label>
      </Form></div>}
    </main>
  );
}
