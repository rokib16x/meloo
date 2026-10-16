import { getT } from "@/i18n/server";
import { Form } from "../ui/form";
import type { Stage, TaskRow } from "@modules/projects/service";
import type { Result } from "../ui/result";

export async function TaskForm({ action, task, projectId, stages, people, submit }: {
  action: (p: Result, f: FormData) => Promise<Result>;
  task?: TaskRow;
  projectId?: string;
  stages: Stage[];
  people: { id: string; name: string }[];
  submit: string;
}) {
  const t = await getT();
  return (
    <Form action={action} submit={submit}>
      {task && <input type="hidden" name="id" value={task.id} />}
      {projectId && <input type="hidden" name="projectId" value={projectId} />}
      <label>{t("Task")}<input name="title" required defaultValue={task?.title ?? ""} maxLength={300} /></label>
      <label>{t("Stage")}<select name="stageId" defaultValue={task?.stage_id ?? stages[0]?.id}>{stages.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <label>{t("Assigned to")}<select name="assigneeId" defaultValue={task?.assignee_id ?? ""}><option value="">—</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>{t("Priority")}<select name="priority" defaultValue={String(task?.priority ?? 0)}><option value="0">{t("Normal")}</option><option value="1">{t("Medium")}</option><option value="2">{t("High")}</option><option value="3">{t("Very high")}</option></select></label>
      <label>{t("Deadline")}<input name="deadline" type="date" defaultValue={task?.deadline ?? ""} /></label>
      <label>{t("Planned hours")}<input name="plannedHours" inputMode="decimal" defaultValue={task?.planned_hours ?? ""} /></label>
      <label>{t("Description")}<textarea name="description" rows={3} defaultValue={task?.description ?? ""} /></label>
    </Form>
  );
}
