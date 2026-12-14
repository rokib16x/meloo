import { notFound } from "next/navigation";
import { getAlert } from "@modules/quality/alerts";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { withTenant } from "@/platform/db/tx";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { StatusBar } from "../../../ui/page-header";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { Chatter } from "../../../ui/kit/chatter";
import { deleteAlertAction, setAlertStageAction, updateAlertAction } from "../../alert-actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function AlertPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const a = await getAlert(s, id).catch(() => notFound());
  const [canWrite, canDelete, people] = await Promise.all([userCan(s, "quality.alert", "write"), userCan(s, "quality.alert", "delete"), withTenant(s.tenantId, async (tx) => (await tx.query("SELECT id, name FROM app_user WHERE is_active ORDER BY name")).rows as { id: string; name: string }[])]);
  const idField = <input type="hidden" name="id" value={a.id} />;
  const stageBtn = (stage: string, label: string) => <Form action={setAlertStageAction} submit={label} className="">{idField}<input type="hidden" name="stage" value={stage} /></Form>;
  const open = a.stage !== "solved";
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Quality"), href: "/quality" }, { label: t("Alerts"), href: "/quality/alerts" }, { label: a.number }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canWrite && a.stage === "new" && stageBtn("in_progress", t("Start working on it"))}
          {canWrite && open && stageBtn("solved", t("Mark as solved"))}
          {canWrite && !open && stageBtn("in_progress", t("Reopen"))}
          {canDelete && <RowMenu><Form action={deleteAlertAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
        </div><StatusBar steps={[{ key: "new", label: t("New") }, { key: "in_progress", label: t("In progress") }, { key: "solved", label: t("Solved") }]} current={a.stage} /></div>
      </ControlPanel>
      <p className="lead"><strong>{a.title}</strong>{a.product_name ? ` · ${a.product_name}` : ""}{a.lot_code ? ` · ${t("batch {code}", { code: a.lot_code })}` : ""}</p>
      <div className="rec">
        <div>
          {canWrite && open ? (
            <div className="card"><Form action={updateAlertAction} submit={t("Save")}>
              {idField}
              <label>{t("What is the problem?")}<input name="title" defaultValue={a.title} required maxLength={160} /></label>
              <label>{t("Batch number")}<input name="lotCode" defaultValue={a.lot_code ?? ""} maxLength={60} /></label>
              <label>{t("Priority")}<select name="priority" defaultValue={String(a.priority)}><option value="0">{t("Low")}</option><option value="1">{t("Normal")}</option><option value="2">{t("High")}</option><option value="3">{t("Urgent")}</option></select></label>
              <label>{t("Assigned to")}<select name="assignedTo" defaultValue={a.assigned_to ?? ""}><option value="" />{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <label>{t("Details")}<textarea name="description" rows={3} defaultValue={a.description ?? ""} maxLength={2000} /></label>
              <label>{t("Root cause")}<textarea name="rootCause" rows={2} defaultValue={a.root_cause ?? ""} maxLength={1000} /></label>
              <label>{t("What was done about it (corrective action)")}<textarea name="correctiveAction" rows={2} defaultValue={a.corrective_action ?? ""} maxLength={1000} /></label>
              <label>{t("What stops it happening again (preventive action)")}<textarea name="preventiveAction" rows={2} defaultValue={a.preventive_action ?? ""} maxLength={1000} /></label>
            </Form></div>
          ) : (
            <div className="card">
              {a.description && <p>{a.description}</p>}
              <p><b>{t("Root cause")}</b><br />{a.root_cause ?? "—"}</p>
              <p><b>{t("What was done about it (corrective action)")}</b><br />{a.corrective_action ?? "—"}</p>
              <p><b>{t("What stops it happening again (preventive action)")}</b><br />{a.preventive_action ?? "—"}</p>
            </div>
          )}
        </div>
        <Chatter session={s} entity="quality.alert" recordId={a.id} />
      </div>
    </main>
  );
}
