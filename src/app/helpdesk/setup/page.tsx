import { listAgents, listSlas, listStages, listTeams } from "@modules/helpdesk/service";
import { listCanned } from "@modules/helpdesk/replies";
import { getWorkingHours } from "@modules/helpdesk/hours";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { StageColor } from "@/app/ui/kit/stage-color";
import { saveHoursAction, deleteCannedAction, deleteSlaAction, deleteStageAction, deleteTeamAction, saveCannedAction, saveSlaAction, saveStageAction, saveTeamAction } from "../actions";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function HelpdeskSetup() {
  const s = await requireSession();
  const t = await getT();
  const [teams, stages, slas, agents, canned, canEdit, hours] = await orNotFound(Promise.all([listTeams(s, true), listStages(s), listSlas(s), listAgents(s), listCanned(s, true), userCan(s, "helpdesk.team", "write"), getWorkingHours(s)]));
  const del = (action: (p: never, f: FormData) => never, id: string) => <RowMenu><Form action={action as never} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={id} /></Form></RowMenu>;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Helpdesk"), href: "/helpdesk" }, { label: t("Setup") }]} />
      <h2>{t("Teams")}</h2>
      {teams.map((x) => (
        <div className="card" key={x.id} style={{ marginBottom: 12 }}>
          {canEdit ? (
            <Form action={saveTeamAction} submit={t("Save")}>
              <input type="hidden" name="id" value={x.id} />
              <label>{t("Name")}<input name="name" defaultValue={x.name} required /></label>
              <label>{t("New tickets go to")}<select name="assignment" defaultValue={x.assignment}><option value="manual">{t("Whoever picks them up")}</option><option value="balanced">{t("The member with the fewest open tickets")}</option></select></label>
              <label>{t("Members")}<select name="memberId" multiple size={Math.min(Math.max(agents.length, 2), 6)} defaultValue={x.members.map((m) => m.id)}>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
            </Form>
          ) : <p>{x.name} · {x.members.map((m) => m.name).join(", ")}</p>}
          {canEdit && del(deleteTeamAction as never, x.id)}
        </div>
      ))}
      {canEdit && <AddDialog title={t("Add a team")} trigger={t("Add a team")} where="inline"><Form action={saveTeamAction} submit={t("Add a team")}><label>{t("Name")}<input name="name" required /></label></Form></AddDialog>}

      <h2>{t("Stages")}</h2>
      <ul className="plain">{stages.map((x) => <li key={x.id}>{canEdit ? <Form action={saveStageAction} submit={t("Save")} className="inline-row"><input type="hidden" name="id" value={x.id} /><input name="name" defaultValue={x.name} required /><input name="seq" type="number" defaultValue={x.seq} style={{ width: 80 }} /><label className="inline"><input type="checkbox" name="isClosing" defaultChecked={x.is_closing} /> {t("Closes the ticket")}</label><StageColor defaultValue={x.color} /></Form> : x.name}{canEdit && del(deleteStageAction as never, x.id)}</li>)}</ul>
      {canEdit && <AddDialog title={t("Add a stage")} trigger={t("Add a stage")} where="inline"><Form action={saveStageAction} submit={t("Add a stage")}><label>{t("Name")}<input name="name" required /></label><label className="inline"><input type="checkbox" name="isClosing" /> {t("Closes the ticket")}</label><label>{t("Colour")}<StageColor /></label></Form></AddDialog>}

      <h2>{t("Service levels")}</h2>
      <p className="muted">{t("A promise to answer, or to solve, within so many hours of a ticket being opened. The tightest one that fits a ticket's team and priority counts.")}</p>
      <div className="scroll"><table className="data"><thead><tr><th>{t("Name")}</th><th>{t("Promise")}</th><th>{t("Hours")}</th><th>{t("Team")}</th><th>{t("From priority")}</th><th /></tr></thead>
        <tbody>{slas.map((x) => <tr key={x.id}><td>{x.name}</td><td>{x.kind === "first_response" ? t("First answer") : t("Solution")}</td><td className="num">{x.target_hours}</td><td>{teams.find((tm) => tm.id === x.team_id)?.name ?? t("Every team")}</td><td>{x.min_priority}</td><td>{canEdit && del(deleteSlaAction as never, x.id)}</td></tr>)}{slas.length === 0 && <tr><td colSpan={6} className="muted">{t("No service levels yet.")}</td></tr>}</tbody></table></div>
      {canEdit && <AddDialog title={t("Add a service level")} trigger={t("Add a service level")} where="inline"><Form action={saveSlaAction} submit={t("Add a service level")}>
        <label>{t("Name")}<input name="name" required placeholder={t("First answer in 4 hours")} /></label>
        <label>{t("Promise")}<select name="kind"><option value="first_response">{t("First answer")}</option><option value="resolution">{t("Solution")}</option></select></label>
        <label>{t("Hours")}<input name="targetHours" inputMode="decimal" required /></label>
        <label>{t("Team")}<select name="teamId"><option value="">{t("Every team")}</option>{teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>{t("From priority")}<select name="minPriority"><option value="0">{t("Normal")}</option><option value="1">{t("Medium")}</option><option value="2">{t("High")}</option><option value="3">{t("Urgent")}</option></select></label>
      </Form></AddDialog>}

      <h2>{t("Working hours")}</h2>
      <p className="muted">{t("When the helpdesk is open. Promised times count only these hours, so a ticket opened on Thursday evening is not late on Friday morning. Leave empty to count round the clock.")}</p>
      {canEdit ? (
        <div className="card" style={{ maxWidth: 640 }}><Form action={saveHoursAction} submit={t("Save")}>
          <label>{t("Time zone")}<input name="timezone" defaultValue={hours.timezone} /></label>
          <table className="data"><tbody>
            {[t("Sun"), t("Mon"), t("Tue"), t("Wed"), t("Thu"), t("Fri"), t("Sat")].map((d, wd) => {
              const mine = hours.windows.filter((w) => w.weekday === wd);
              return <tr key={wd}><td>{d}</td>{[0, 1].map((n) => <td key={n}><input type="time" name={`h-${wd}-${n}-start`} defaultValue={mine[n]?.start ?? ""} aria-label={`${d} ${t("from")}`} /> – <input type="time" name={`h-${wd}-${n}-end`} defaultValue={mine[n]?.end ?? ""} aria-label={`${d} ${t("to")}`} /></td>)}</tr>;
            })}
          </tbody></table>
        </Form></div>
      ) : <p>{hours.windows.length ? hours.windows.map((w) => `${w.weekday} ${w.start}–${w.end}`).join(", ") : t("Round the clock")}</p>}

      <h2>{t("Saved replies")}</h2>
      <p className="muted">{t("Answers agents can drop into a reply. Use {customer}, {agent}, {number} and {subject} to fill in the ticket's details.")}</p>
      {canned.map((c) => (
        <div className="card" key={c.id}>
          {canEdit ? (
            <>
              <Form action={saveCannedAction} submit={t("Save")}>
                <input type="hidden" name="id" value={c.id} />
                <label>{t("Name")}<input name="name" defaultValue={c.name} required maxLength={80} /></label>
                <label>{t("Text")}<textarea name="body" rows={3} defaultValue={c.body} required maxLength={2000} /></label>
                <label className="inline"><input type="checkbox" name="isActive" defaultChecked={c.is_active} /> {t("In use")}</label>
              </Form>
              {del(deleteCannedAction as never, c.id)}
            </>
          ) : <p><b>{c.name}</b>: {c.body}</p>}
        </div>
      ))}
      {canned.length === 0 && <p className="muted">{t("No saved replies yet.")}</p>}
      {canEdit && <AddDialog title={t("Add a saved reply")} trigger={t("Add a saved reply")} where="inline"><Form action={saveCannedAction} submit={t("Add a saved reply")}><label>{t("Name")}<input name="name" required maxLength={80} /></label><label>{t("Text")}<textarea name="body" rows={3} required maxLength={2000} /></label></Form></AddDialog>}
    </main>
  );
}
