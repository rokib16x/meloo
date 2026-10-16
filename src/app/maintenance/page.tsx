import Link from "next/link";
import { listEquipment, listRequests, maintenanceStats } from "@modules/maintenance/service";
import { listUsers } from "@/platform/identity/admin";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { KpiStrip } from "../ui/kit/dashboard";
import { createRequestAction, moveRequestAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function MaintenancePage({ searchParams }: { searchParams: Promise<{ all?: string; mine?: string; q?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const [rows, equipment, stats, canCreate, canWork] = await orNotFound(Promise.all([listRequests(s, { open: sp.all !== "1", mine: sp.mine === "1", q: sp.q }), listEquipment(s), maintenanceStats(s), userCan(s, "maintenance.request", "create"), userCan(s, "maintenance.request", "write")]));
  const people = canCreate ? (await listUsers(s).catch(() => [])).filter((u) => u.isActive) : [];
  const stage = { new: t("New"), in_progress: t("In progress"), repaired: t("Repaired"), scrapped: t("Scrapped") };
  const tone = { new: "info", in_progress: "warn", repaired: "ok", scrapped: "bad" };
  const PRIORITY = [t("Low"), t("Medium"), t("High"), t("Urgent")];
  return (
    <main style={{ maxWidth: 1000 }}>
      <ControlPanel crumbs={[{ label: t("Maintenance") }]}>
        <form className="toolbar" action="/maintenance"><input name="q" defaultValue={sp.q ?? ""} placeholder={t("Search request or equipment")} aria-label={t("Search")} />{sp.all === "1" && <input type="hidden" name="all" value="1" />}{sp.mine === "1" && <input type="hidden" name="mine" value="1" />}<button className="btn ghost" type="submit">{t("Search")}</button></form>
      </ControlPanel>
      <KpiStrip items={[
        { label: t("Open requests"), value: String(stats.open) },
        { label: t("Overdue"), value: String(stats.overdue), tone: stats.overdue ? "bad" : undefined },
        { label: t("Urgent"), value: String(stats.urgent), tone: stats.urgent ? "warn" : undefined },
        { label: t("Repaired this month"), value: String(stats.doneThisMonth) },
      ]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Request")}</th><th>{t("Equipment")}</th><th>{t("Kind")}</th><th>{t("Priority")}</th><th>{t("Assigned to")}</th><th>{t("Scheduled")}</th><th>{t("Stage")}</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td><b>{r.number}</b> {r.title}</td><td>{r.equipment_name}</td><td>{r.kind === "preventive" ? t("Preventive") : t("Repair")}</td><td>{PRIORITY[r.priority]}</td><td>{r.assignee_name ?? "—"}</td>
              <td>{r.scheduled_for ?? ""}{r.overdue && <span className="badge bad" style={{ marginLeft: 6 }}>{t("Late")}</span>}</td><td><span className={`badge ${tone[r.stage]}`}>{stage[r.stage]}</span></td>
              <td>{canWork && (
                <Form action={moveRequestAction} submit={t("Move")} className="inline-row">
                  <input type="hidden" name="id" value={r.id} />
                  <select name="stage" defaultValue={r.stage} aria-label={t("Stage")}>{(["new", "in_progress", "repaired", "scrapped"] as const).map((x) => <option key={x} value={x}>{stage[x]}</option>)}</select>
                  <input name="hours" placeholder={t("Hours")} aria-label={t("Hours")} style={{ width: 70 }} />
                </Form>
              )}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={8} className="muted">{t("No requests.")}</td></tr>}
        </tbody>
      </table></div>
      {sp.all !== "1" && <p className="muted"><Link href="/maintenance?all=1">{t("Show finished requests too")}</Link></p>}
      {canCreate && equipment.length > 0 && (
        <div className="card"><h3>{t("Raise a request")}</h3><Form action={createRequestAction} submit={t("Raise request")}>
          <label>{t("Equipment")}<select name="equipmentId">{equipment.map((e) => <option key={e.id} value={e.id}>{e.name}{e.place ? ` (${e.place})` : ""}</option>)}</select></label>
          <label>{t("What is wrong?")}<input name="title" required maxLength={160} /></label>
          <label>{t("Details")}<textarea name="description" rows={2} maxLength={4000} /></label>
          <label>{t("Priority")}<select name="priority" defaultValue="1">{PRIORITY.map((p, i) => <option key={i} value={i}>{p}</option>)}</select></label>
          <label>{t("Needed by")}<input name="scheduledFor" type="date" /></label>
          <label>{t("Assign to")}<select name="assigneeId"><option value="">—</option>{people.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        </Form></div>
      )}
      {equipment.length === 0 && <p className="muted">{t("Add equipment first (Equipment).")}</p>}
    </main>
  );
}
