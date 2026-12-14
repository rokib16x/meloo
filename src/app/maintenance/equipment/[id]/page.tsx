import Link from "next/link";
import { notFound } from "next/navigation";
import { listEquipment, listPlans, listRequests } from "@modules/maintenance/service";
import { listUsers } from "@/platform/identity/admin";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { userCan } from "../../../ui/can";
import { Form } from "../../../ui/form";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { deleteEquipmentAction, deletePlanAction, savePlanAction, saveEquipmentAction } from "../../actions";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function EquipmentDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const e = (await listEquipment(s, true)).find((x) => x.id === id);
  if (!e) notFound();
  const [plans, history, canEdit, canDelete] = await Promise.all([listPlans(s, id), listRequests(s, { equipmentId: id }), userCan(s, "maintenance.equipment", "write"), userCan(s, "maintenance.equipment", "delete")]);
  const people = canEdit ? (await listUsers(s).catch(() => [])).filter((u) => u.isActive) : [];
  const idField = <input type="hidden" name="id" value={e.id} />;
  const stage = { new: t("New"), in_progress: t("In progress"), repaired: t("Repaired"), scrapped: t("Scrapped") };
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Maintenance"), href: "/maintenance" }, { label: t("Equipment"), href: "/maintenance/equipment" }, { label: e.name }]}>
        <div className="rec-head no-print"><div className="toolbar">{canDelete && <RowMenu><Form action={deleteEquipmentAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}</div></div>
      </ControlPanel>
      {canEdit && <div className="card"><Form action={saveEquipmentAction} submit={t("Save")}>{idField}
        <label>{t("Name")}<input name="name" required maxLength={120} defaultValue={e.name} /></label>
        <label>{t("Serial number")}<input name="serial" maxLength={80} defaultValue={e.serial ?? ""} /></label>
        <label>{t("Category")}<input name="category" maxLength={60} defaultValue={e.category ?? ""} /></label>
        <label>{t("Where")}<input name="place" maxLength={120} defaultValue={e.place ?? ""} /></label>
        <label>{t("Responsible")}<select name="responsibleId" defaultValue={e.responsible_id ?? ""}><option value="">—</option>{people.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <label>{t("Bought on")}<input name="purchasedOn" type="date" defaultValue={e.purchased_on ?? ""} /></label>
        <label>{t("Warranty until")}<input name="warrantyUntil" type="date" defaultValue={e.warranty_until ?? ""} /></label>
        <label className="inline"><input type="checkbox" name="isActive" defaultChecked={e.is_active} /> {t("In use")}</label>
      </Form></div>}
      <h2>{t("Preventive plans")}</h2>
      <p className="muted">{t("A plan raises a request every so many days, starting on the date given.")}</p>
      {plans.map((p) => (
        <div className="card" key={p.id}>
          {canEdit ? (
            <>
              <Form action={savePlanAction} submit={t("Save")} className="inline-row">{idField}<input type="hidden" name="planId" value={p.id} />
                <input name="title" defaultValue={p.title} required maxLength={160} aria-label={t("What to do")} />
                <input name="everyDays" type="number" min={1} defaultValue={p.every_days} aria-label={t("Every (days)")} style={{ width: 90 }} />
                <input name="nextDue" type="date" defaultValue={p.next_due} aria-label={t("Next due")} />
                <label className="inline"><input type="checkbox" name="isActive" defaultChecked={p.is_active} /> {t("In use")}</label>
              </Form>
              <RowMenu><Form action={deletePlanAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="planId" value={p.id} /></Form></RowMenu>
            </>
          ) : <p>{p.title} · {t("every {n} days", { n: p.every_days })} · {p.next_due}</p>}
        </div>
      ))}
      {canEdit && <AddDialog title={t("Add a plan")} trigger={t("Add a plan")} where="inline"><Form action={savePlanAction} submit={t("Add a plan")}>{idField}
        <label>{t("What to do")}<input name="title" required maxLength={160} /></label>
        <label>{t("Every (days)")}<input name="everyDays" type="number" min={1} defaultValue={30} required /></label>
        <label>{t("First due")}<input name="nextDue" type="date" required /></label>
      </Form></AddDialog>}
      <h2>{t("History")}</h2>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Request")}</th><th>{t("Stage")}</th><th>{t("Raised")}</th><th>{t("Hours")}</th></tr></thead>
        <tbody>
          {history.map((r) => <tr key={r.id}><td><b>{r.number}</b> {r.title}</td><td>{stage[r.stage]}</td><td>{r.created_at.slice(0, 10)}</td><td className="num">{r.hours ?? ""}</td></tr>)}
          {history.length === 0 && <tr><td colSpan={4} className="muted">{t("No requests for this equipment yet.")}</td></tr>}
        </tbody>
      </table></div>
      <p className="muted"><Link href="/maintenance">← {t("Requests")}</Link></p>
    </main>
  );
}
