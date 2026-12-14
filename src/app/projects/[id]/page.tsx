import Link from "next/link";
import { notFound } from "next/navigation";
import { getProject, listAssignees, listStages, listTime, projectStats, taskBoard } from "@modules/projects/service";
import { listMilestones } from "@modules/projects/planning";
import { listParties } from "@modules/contacts/service";
import { requireSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { Chatter } from "../../ui/kit/chatter";
import { StatButtons } from "../../ui/kit/stat-buttons";
import { Attachments } from "../../ui/attachments";
import { CustomFieldsCard } from "../../ui/custom-fields";
import { ProjectForm } from "../project-form";
import { TaskForm } from "../task-form";
import { KanbanDnd } from "../../ui/kit/kanban-dnd";
import { dragTaskAction, createTaskAction, deleteMilestoneAction, deleteProjectAction, invoiceTimeAction, moveTaskAction, reachMilestoneAction, saveMilestoneAction, saveProjectAction, setProjectStateAction } from "../actions";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";
const stars = (n: number) => "★".repeat(n) + "☆".repeat(3 - n);

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const project = await getProject(s, id).catch(() => notFound());
  const [stages, people, board, stats, canManage, canTask, { rows: customers }, hours] = await Promise.all([
    listStages(s), listAssignees(s), taskBoard(s, { projectId: id }), projectStats(s, id), userCan(s, "projects.project", "write"), userCan(s, "projects.task", "create"),
    listParties(s, { role: "customer", pageSize: 300 }), listTime(s, { projectId: id, pageSize: 10 }).catch(() => null),
  ]);
  const milestones = await listMilestones(s, id);
  const billing = (await withTenant(s.tenantId, async (tx) => (await tx.query("SELECT 1 FROM module_state WHERE module = 'projects_billing' AND state = 'installed'")).rowCount)) === 1;
  const open = project.state === "active";
  const idField = <input type="hidden" name="id" value={project.id} />;
  const taskCount = board.reduce((n, c) => n + c.tasks.length, 0);
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Projects"), href: "/projects" }, { label: project.name }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canManage && billing && open && project.billable && Number(stats.unbilled_hours) > 0 && (
            <Form action={invoiceTimeAction} submit={t("Invoice the hours ({amount})", { amount: stats.unbilled_amount })} className="">{idField}<input name="taxRate" inputMode="decimal" placeholder={t("Tax % on the invoice")} style={{ width: 130 }} /></Form>
          )}
          {canManage && <Form action={setProjectStateAction} submit={open ? t("Close project") : t("Reopen project")} className="" tone="ghost">{idField}<input type="hidden" name="state" value={open ? "closed" : "active"} /></Form>}
          {canManage && taskCount === 0 && hours?.total === 0 && <RowMenu><Form action={deleteProjectAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
        </div>{!open && <span className="badge">{t("Closed")}</span>}</div>
      </ControlPanel>
      <StatButtons always stats={[
        { label: t("Open tasks"), count: project.open_tasks, href: `/projects/tasks?project=${project.id}` },
        { label: t("Hours logged"), count: stats.hours_logged, href: `/projects/time?project=${project.id}` },
        ...(stats.remaining_hours !== null ? [{ label: t("Hours left"), count: stats.remaining_hours, href: "#" }] : []),
        ...(project.billable ? [{ label: t("Not invoiced yet"), count: stats.unbilled_amount, href: "#" }] : []),
      ]} />
      <p className="lead">{project.number}{project.customer_name ? ` · ${project.customer_name}` : ""}{stats.progress !== null ? ` · ${t("{pct}% of the planned hours used", { pct: stats.progress })}` : ""}</p>
      <div className="rec">
        <div>
          <h2>{t("Tasks")}</h2>
          <KanbanDnd move={dragTaskAction}>
            {board.map((c) => (
              <section className="kcol" key={c.stage.id} aria-label={c.stage.name} data-col={c.stage.id} data-color={c.stage.color ?? undefined}>
                <header><b>{c.stage.name}</b><span>{c.tasks.length} · {c.hours} h</span></header>
                {c.tasks.map((x) => {
                  const here = stages.findIndex((st) => st.id === x.stage_id);
                  return (
                    <article className="kcard lead" key={x.id} data-card={canTask && open ? x.id : undefined} draggable={canTask && open}>
                      <Link href={`/projects/tasks/${x.id}`}><b>{x.title}</b></Link>
                      <span className="muted">{x.number}{x.assignee_name ? ` · ${x.assignee_name}` : ""}</span>
                      <span className="muted">{stars(x.priority)}{x.deadline ? ` · ${x.deadline}` : ""}{x.overdue ? ` · ${t("Late")}` : ""}</span>
                      {x.planned_hours && <span className="muted">{x.hours_logged} / {x.planned_hours} h</span>}
                      {canTask && open && (
                        <span className="kmove">
                          {here > 0 && <form action={moveTaskAction}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="stageId" value={stages[here - 1]!.id} /><button aria-label={t("Move to the previous stage")} title={stages[here - 1]!.name}>‹</button></form>}
                          {here < stages.length - 1 && <form action={moveTaskAction}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="stageId" value={stages[here + 1]!.id} /><button aria-label={t("Move to the next stage")} title={stages[here + 1]!.name}>›</button></form>}
                        </span>
                      )}
                    </article>
                  );
                })}
                {c.tasks.length === 0 && <p className="muted">{t("Nothing here.")}</p>}
              </section>
            ))}
          </KanbanDnd>
          <h2>{t("Milestones")}</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Milestone")}</th><th>{t("Due")}</th><th style={{ textAlign: "right" }}>{t("Tasks done")}</th><th>{t("Status")}</th><th /></tr></thead>
            <tbody>
              {milestones.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}</td><td>{m.due_date ?? ""}</td><td className="num" style={{ textAlign: "right" }}>{m.done} / {m.tasks}</td>
                  <td>{m.reached_at ? <span className="badge ok">{t("Reached")}</span> : m.late ? <span className="badge bad">{t("Late")}</span> : <span className="badge info">{t("Open")}</span>}</td>
                  <td>{canManage && (<>
                    <Form action={reachMilestoneAction} submit={m.reached_at ? t("Reopen") : t("Mark reached")} className="" tone="ghost"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="reached" value={m.reached_at ? "no" : "yes"} /></Form>
                    <RowMenu><Form action={deleteMilestoneAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={m.id} /></Form></RowMenu>
                  </>)}</td>
                </tr>
              ))}
              {milestones.length === 0 && <tr><td colSpan={5} className="muted">{t("No milestones yet.")}</td></tr>}
            </tbody>
          </table></div>
          {canManage && open && <AddDialog title={t("Add a milestone")} trigger={t("Add a milestone")} where="inline"><Form action={saveMilestoneAction} submit={t("Add a milestone")}><input type="hidden" name="projectId" value={project.id} /><label>{t("Name")}<input name="name" required maxLength={120} /></label><label>{t("Due")}<input name="dueDate" type="date" /></label></Form></AddDialog>}
          {canTask && open && <div className="card" style={{ marginTop: 12 }}><h3>{t("Add a task")}</h3><TaskForm action={createTaskAction} projectId={project.id} stages={stages} people={people} submit={t("Add task")} /></div>}
          {hours && hours.rows.length > 0 && (
            <>
              <h2>{t("Latest hours")}</h2>
              <div className="scroll"><table className="data"><tbody>{hours.rows.map((h) => <tr key={h.id}><td>{h.work_date}</td><td>{h.user_name}</td><td>{h.task_title ?? ""}</td><td className="num" style={{ textAlign: "right" }}>{h.hours}</td><td>{h.invoice_id && <span className="badge ok">{t("Invoiced")}</span>}</td></tr>)}</tbody></table></div>
            </>
          )}
          {canManage && open && <><h2>{t("Project details")}</h2><div className="card"><ProjectForm action={saveProjectAction} project={project} customers={customers.map((c) => ({ id: c.id, name: c.name }))} people={people} submit={t("Save")} /></div></>}
          <CustomFieldsCard session={s} entity="projects.project" recordId={id} />
          <Attachments session={s} entity="projects.project" recordId={id} />
        </div>
        <Chatter session={s} entity="projects.project" recordId={id} />
      </div>
    </main>
  );
}
