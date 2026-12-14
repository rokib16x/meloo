import Link from "next/link";
import { notFound } from "next/navigation";
import { getTask, listAssignees, listStages, listTasks, listTime } from "@modules/projects/service";
import { listDependencies, listMilestones } from "@modules/projects/planning";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { StatusBar } from "../../../ui/page-header";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { Chatter } from "../../../ui/kit/chatter";
import { StatButtons } from "../../../ui/kit/stat-buttons";
import { Attachments } from "../../../ui/attachments";
import { TaskForm } from "../../task-form";
import { addDependencyAction, cancelTaskAction, deleteTaskAction, deleteTimeAction, logTimeAction, removeDependencyAction, reopenTaskAction, saveTaskAction, setTaskMilestoneAction, startTimerAction } from "../../actions";
import { DeleteForm, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const task = await getTask(s, id).catch(() => notFound());
  const [stages, people, subs, time, canWrite, canDelete, canLog] = await Promise.all([
    listStages(s), listAssignees(s), listTasks(s, { parentId: id, pageSize: 50 }), listTime(s, { taskId: id, pageSize: 50 }).catch(() => null),
    userCan(s, "projects.task", "write"), userCan(s, "projects.task", "delete"), userCan(s, "projects.timesheet", "create"),
  ]);
  const [deps, milestones, siblings] = await Promise.all([listDependencies(s, id), listMilestones(s, task.project_id), listTasks(s, { projectId: task.project_id, states: ["open", "done"], pageSize: 200 })]);
  const waitingIds = new Set(deps.waitingFor.map((x) => x.id));
  const candidates = siblings.rows.filter((x) => x.id !== id && !waitingIds.has(x.id));
  const stateLabel = { open: t("Open"), done: t("Done"), cancelled: t("Cancelled") };
  const idField = <input type="hidden" name="id" value={task.id} />;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Projects"), href: "/projects" }, { label: task.project_name, href: `/projects/${task.project_id}` }, { label: task.title }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canWrite && task.state === "cancelled" && <Form action={reopenTaskAction} submit={t("Reopen")} className="" tone="ghost">{idField}</Form>}
          {canWrite && task.state === "done" && <Form action={reopenTaskAction} submit={t("Reopen")} className="" tone="ghost">{idField}</Form>}
          {canWrite && task.state === "open" && <Form action={cancelTaskAction} submit={t("Cancel task")} className="" tone="ghost">{idField}</Form>}
          {canDelete && <RowMenu><Form action={deleteTaskAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}<input type="hidden" name="back" value={`/projects/${task.project_id}`} /></Form></RowMenu>}
        </div><StatusBar steps={stages.map((x) => ({ key: x.id, label: x.name }))} current={task.stage_id} cancelled={task.state === "cancelled"} /></div>
      </ControlPanel>
      <StatButtons always stats={[{ label: t("Hours logged"), count: task.hours_logged, href: `/projects/time?task=${task.id}` }, ...(task.planned_hours ? [{ label: t("Hours planned"), count: task.planned_hours, href: "#" }] : []), { label: t("Sub-tasks"), count: subs.total, href: "#subtasks" }]} />
      <p className="lead">{task.number}{task.assignee_name ? ` · ${task.assignee_name}` : ""}{task.overdue ? ` · ${t("Late")}` : ""}</p>
      <div className="rec">
        <div>
          {canWrite && task.state !== "cancelled" ? <div className="card"><TaskForm action={saveTaskAction} task={task} stages={stages} people={people} submit={t("Save")} /></div> : <p className="muted">{task.description}</p>}
          <h2>{t("Planning")}</h2>
          <div className="card">
            <p><b>{t("Waits for")}</b></p>
            <ul className="plain">{deps.waitingFor.map((d) => (
              <li key={d.id}><Link href={`/projects/tasks/${d.id}`}>{d.number} {d.title}</Link> <span className={`badge ${d.state === "done" ? "ok" : "warn"}`}>{stateLabel[d.state]}</span>
                {canWrite && <RowMenu><Form action={removeDependencyAction} submit={t("Remove")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={task.id} /><input type="hidden" name="waitsForId" value={d.id} /></Form></RowMenu>}</li>
            ))}{deps.waitingFor.length === 0 && <li className="muted">{t("Nothing. It can be started and finished any time.")}</li>}</ul>
            {canWrite && candidates.length > 0 && task.state !== "cancelled" && (
              <Form action={addDependencyAction} submit={t("Add")} className="inline-row">{idField}<select name="waitsForId" aria-label={t("Waits for")}>{candidates.map((x) => <option key={x.id} value={x.id}>{x.number} {x.title}</option>)}</select></Form>
            )}
            {deps.blocking.length > 0 && <p className="muted">{t("Others waiting for this task: {list}", { list: deps.blocking.map((x) => x.number).join(", ") })}</p>}
            <p><b>{t("Milestone")}</b></p>
            {canWrite && milestones.length > 0 ? (
              <Form action={setTaskMilestoneAction} submit={t("Save")} className="inline-row">{idField}<select name="milestoneId" defaultValue={task.milestone_id ?? ""} aria-label={t("Milestone")}><option value="">—</option>{milestones.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Form>
            ) : <p>{task.milestone_name ?? "—"}</p>}
          </div>
          {canLog && task.state !== "cancelled" && (
            <>
              <h2>{t("Log your hours")}</h2>
              <div className="card"><Form action={startTimerAction} submit={t("Start timer")} className="inline-row"><input type="hidden" name="projectId" value={task.project_id} /><input type="hidden" name="taskId" value={task.id} /><span className="muted">{t("Count the time as you work; stop it on your timesheet.")}</span></Form></div>
              <div className="card"><Form action={logTimeAction} submit={t("Log hours")}>
                <input type="hidden" name="projectId" value={task.project_id} /><input type="hidden" name="taskId" value={task.id} />
                <label>{t("Date")}<input name="workDate" type="date" defaultValue={today} required /></label>
                <label>{t("Hours")}<input name="hours" inputMode="decimal" required placeholder="1.5" /></label>
                <label>{t("What did you do?")}<input name="description" /></label>
              </Form></div>
            </>
          )}
          {time && time.rows.length > 0 && (
            <div className="scroll"><table className="data"><thead><tr><th>{t("Date")}</th><th>{t("Who")}</th><th>{t("What")}</th><th style={{ textAlign: "right" }}>{t("Hours")}</th><th /></tr></thead>
              <tbody>{time.rows.map((h) => <tr key={h.id}><td>{h.work_date}</td><td>{h.user_name}</td><td>{h.description ?? ""}</td><td className="num" style={{ textAlign: "right" }}>{h.hours}</td><td>{!h.invoice_id && h.user_id === s.userId && <RowMenu><DeleteForm action={deleteTimeAction} label={t("Remove")} confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={h.id} /></DeleteForm></RowMenu>}{h.invoice_id && <span className="badge ok">{t("Invoiced")}</span>}</td></tr>)}</tbody></table></div>
          )}
          {subs.total > 0 && (
            <>
              <h2 id="subtasks">{t("Sub-tasks")}</h2>
              <ul className="plain">{subs.rows.map((x) => <li key={x.id}><Link href={`/projects/tasks/${x.id}`}>{x.title}</Link> <span className="muted">{x.stage_name}</span></li>)}</ul>
            </>
          )}
          <Attachments session={s} entity="projects.task" recordId={id} />
        </div>
        <Chatter session={s} entity="projects.task" recordId={id} />
      </div>
    </main>
  );
}
