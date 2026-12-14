import { listLostReasons, listOwners, listStages, listTags } from "@modules/crm/service";
import { listScoreRules, listTeamsWithMembers } from "@modules/crm/depth";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { createTagAction, deleteReasonAction, deleteScoreRuleAction, deleteStageAction, deleteTagAction, deleteTeamAction, saveReasonAction, saveScoreRuleAction, saveStageAction, saveTeamAction, setTeamMembersAction } from "../actions";
import { StageColor } from "@/app/ui/kit/stage-color";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function CrmSetup() {
  const s = await requireSession();
  const t = await getT();
  const [stages, reasons, tags, teams, owners, rules, canManage, canTag] = await orNotFound(Promise.all([listStages(s), listLostReasons(s), listTags(s), listTeamsWithMembers(s), listOwners(s), listScoreRules(s), userCan(s, "crm.stage", "write"), userCan(s, "crm.tag", "create")]));
  const del = (action: (p: never, f: FormData) => never, id: string, label: string) => (
    <RowMenu><Form action={action as never} submit={label} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={id} /></Form></RowMenu>
  );
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Pipeline"), href: "/crm" }, { label: t("Setup") }]} />
      <h2>{t("Pipeline stages")}</h2>
      <p className="muted">{t("A deal moves left to right. The percentage is the chance of winning once a deal reaches the stage; it sets the forecast.")}</p>
      <div className="scroll"><table className="data"><thead><tr><th>{t("Stage")}</th><th>{t("Order")}</th><th>{t("Chance (%)")}</th><th /></tr></thead><tbody>
        {stages.map((x) => (
          <tr key={x.id}><td colSpan={3}>
            {canManage ? <Form action={saveStageAction} submit={t("Save")} className="inline-row"><input type="hidden" name="id" value={x.id} /><input name="name" defaultValue={x.name} aria-label={t("Stage")} required /><input name="seq" type="number" defaultValue={x.seq} aria-label={t("Order")} style={{ width: 80 }} /><input name="probability" defaultValue={Number(x.probability)} aria-label={t("Chance (%)")} style={{ width: 80 }} /><StageColor defaultValue={x.color} /></Form> : `${x.name} · ${Number(x.probability)}%`}
          </td><td>{canManage && del(deleteStageAction as never, x.id, t("Delete"))}</td></tr>
        ))}
      </tbody></table></div>
      {canManage && <AddDialog title={t("Add a stage")} trigger={t("Add a stage")} where="inline"><Form action={saveStageAction} submit={t("Add a stage")}><label>{t("Stage")}<input name="name" required /></label><label>{t("Chance (%)")}<input name="probability" defaultValue="50" inputMode="decimal" /></label><label>{t("Colour")}<StageColor /></label></Form></AddDialog>}

      <h2>{t("Why deals are lost")}</h2>
      <ul className="plain">{reasons.map((r) => <li key={r.id}>{r.name} {canManage && del(deleteReasonAction as never, r.id, t("Delete"))}</li>)}</ul>
      {canManage && <AddDialog title={t("Add a reason")} trigger={t("Add a reason")} where="inline"><Form action={saveReasonAction} submit={t("Add a reason")}><label>{t("Reason")}<input name="name" required /></label></Form></AddDialog>}

      <h2>{t("Tags")}</h2>
      <ul className="plain">{tags.map((r) => <li key={r.id}>{r.name} {canManage && del(deleteTagAction as never, r.id, t("Delete"))}</li>)}</ul>
      {canTag && <AddDialog title={t("Add a tag")} trigger={t("Add a tag")} where="inline"><Form action={createTagAction} submit={t("Add a tag")}><label>{t("Tag")}<input name="name" required /></label></Form></AddDialog>}

      <h2>{t("Sales teams")}</h2>
      <p className="muted">{t("A team can hand new leads out by itself: a lead with no salesperson goes to the member with the fewest open deals.")}</p>
      {teams.map((r) => (
        <div className="card" key={r.id}>
          <b>{r.name}</b>{r.leader_id ? ` · ${owners.find((o) => o.id === r.leader_id)?.name ?? ""}` : ""}
          {canManage ? (
            <Form action={setTeamMembersAction} submit={t("Save members")}>
              <input type="hidden" name="id" value={r.id} />
              <label>{t("New leads are")}<select name="assignment" defaultValue={r.assignment}><option value="manual">{t("left for people to pick up")}</option><option value="balanced">{t("handed out evenly")}</option></select></label>
              <fieldset><legend>{t("Members")}</legend>{owners.map((o) => <label key={o.id} className="inline"><input type="checkbox" name="memberId" value={o.id} defaultChecked={r.members.some((m) => m.id === o.id)} /> {o.name}</label>)}</fieldset>
            </Form>
          ) : <p>{r.members.map((m) => m.name).join(", ") || "—"}</p>}
          {canManage && del(deleteTeamAction as never, r.id, t("Delete"))}
        </div>
      ))}
      {canManage && <AddDialog title={t("Add a team")} trigger={t("Add a team")} where="inline"><Form action={saveTeamAction} submit={t("Add a team")}><label>{t("Team")}<input name="name" required /></label><label>{t("Team leader")}<select name="leaderId"><option value="">—</option>{owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label></Form></AddDialog>}

      <h2>{t("Lead scoring")}</h2>
      <p className="muted">{t("Each rule that matches a lead adds its points. Higher scores can be listed first.")}</p>
      <ul className="plain">{rules.map((r) => <li key={r.id}>{r.name}: {r.field === "source" ? t("source is {v}", { v: r.value ?? "" }) : r.field === "expected_revenue" ? t("revenue at least {v}", { v: r.value ?? "" }) : r.field === "priority" ? t("priority at least {v}", { v: r.value ?? "" }) : r.field === "has_email" ? t("has an email") : r.field === "has_phone" ? t("has a phone number") : t("has a company")} → <b>{r.points > 0 ? `+${r.points}` : r.points}</b> {canManage && del(deleteScoreRuleAction as never, r.id, t("Delete"))}</li>)}</ul>
      {rules.length === 0 && <p className="muted">{t("No scoring rules yet.")}</p>}
      {canManage && <AddDialog title={t("Add a rule")} trigger={t("Add a rule")} where="inline"><Form action={saveScoreRuleAction} submit={t("Add a rule")}>
        <label>{t("Name")}<input name="name" required maxLength={80} /></label>
        <label>{t("Look at")}<select name="field"><option value="source">{t("The source (is)")}</option><option value="expected_revenue">{t("Expected revenue (at least)")}</option><option value="priority">{t("Priority 0 to 3 (at least)")}</option><option value="has_email">{t("An email is filled in")}</option><option value="has_phone">{t("A phone number is filled in")}</option><option value="has_company">{t("A company is filled in")}</option></select></label>
        <label>{t("Value (for the first three)")}<input name="value" maxLength={80} /></label>
        <label>{t("Points (negative takes away)")}<input name="points" type="number" min={-100} max={100} defaultValue={10} /></label>
      </Form></AddDialog>}
    </main>
  );
}
