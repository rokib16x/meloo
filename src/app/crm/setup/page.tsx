import { listLostReasons, listOwners, listStages, listTags, listTeams } from "@modules/crm/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { createTagAction, deleteReasonAction, deleteStageAction, deleteTagAction, deleteTeamAction, saveReasonAction, saveStageAction, saveTeamAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function CrmSetup() {
  const s = await requireSession();
  const t = await getT();
  const [stages, reasons, tags, teams, owners, canManage, canTag] = await orNotFound(Promise.all([listStages(s), listLostReasons(s), listTags(s), listTeams(s), listOwners(s), userCan(s, "crm.stage", "write"), userCan(s, "crm.tag", "create")]));
  const del = (action: (p: never, f: FormData) => never, id: string, label: string) => (
    <Form action={action as never} submit={label} className=""><input type="hidden" name="id" value={id} /></Form>
  );
  return (
    <main style={{ maxWidth: 900 }}>
      <ControlPanel crumbs={[{ label: t("Pipeline"), href: "/crm" }, { label: t("Setup") }]} />
      <h2>{t("Pipeline stages")}</h2>
      <p className="muted">{t("A deal moves left to right. The percentage is the chance of winning once a deal reaches the stage; it sets the forecast.")}</p>
      <div className="scroll"><table className="data"><thead><tr><th>{t("Stage")}</th><th>{t("Order")}</th><th>{t("Chance (%)")}</th><th /></tr></thead><tbody>
        {stages.map((x) => (
          <tr key={x.id}><td colSpan={3}>
            {canManage ? <Form action={saveStageAction} submit={t("Save")} className="inline-row"><input type="hidden" name="id" value={x.id} /><input name="name" defaultValue={x.name} aria-label={t("Stage")} required /><input name="seq" type="number" defaultValue={x.seq} aria-label={t("Order")} style={{ width: 80 }} /><input name="probability" defaultValue={Number(x.probability)} aria-label={t("Chance (%)")} style={{ width: 80 }} /></Form> : `${x.name} · ${Number(x.probability)}%`}
          </td><td>{canManage && del(deleteStageAction as never, x.id, t("Delete"))}</td></tr>
        ))}
      </tbody></table></div>
      {canManage && <div className="card"><Form action={saveStageAction} submit={t("Add a stage")}><label>{t("Stage")}<input name="name" required /></label><label>{t("Chance (%)")}<input name="probability" defaultValue="50" inputMode="decimal" /></label></Form></div>}

      <h2>{t("Why deals are lost")}</h2>
      <ul className="plain">{reasons.map((r) => <li key={r.id}>{r.name} {canManage && del(deleteReasonAction as never, r.id, t("Delete"))}</li>)}</ul>
      {canManage && <div className="card"><Form action={saveReasonAction} submit={t("Add a reason")}><label>{t("Reason")}<input name="name" required /></label></Form></div>}

      <h2>{t("Tags")}</h2>
      <ul className="plain">{tags.map((r) => <li key={r.id}>{r.name} {canManage && del(deleteTagAction as never, r.id, t("Delete"))}</li>)}</ul>
      {canTag && <div className="card"><Form action={createTagAction} submit={t("Add a tag")}><label>{t("Tag")}<input name="name" required /></label></Form></div>}

      <h2>{t("Sales teams")}</h2>
      <ul className="plain">{teams.map((r) => <li key={r.id}>{r.name}{r.leader_id ? ` · ${owners.find((o) => o.id === r.leader_id)?.name ?? ""}` : ""} {canManage && del(deleteTeamAction as never, r.id, t("Delete"))}</li>)}</ul>
      {canManage && <div className="card"><Form action={saveTeamAction} submit={t("Add a team")}><label>{t("Team")}<input name="name" required /></label><label>{t("Team leader")}<select name="leaderId"><option value="">—</option>{owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label></Form></div>}
    </main>
  );
}
