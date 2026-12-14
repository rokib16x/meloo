"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  cancelTask, createProject, createTask, deleteProject, deleteStage, deleteTask, deleteTime, logTime, moveTask, reopenTask, saveStage, setProjectState, updateProject, updateTask, updateTime,
  type ProjectInput, type TaskInput,
} from "@modules/projects/service";
import { invoiceProjectTime } from "@modules/projects_billing/service";
import { discardTimer, startTimer, stopTimer } from "@modules/projects/timer";
import { addDependency, deleteMilestone, removeDependency, saveMilestone, setMilestoneReached, setTaskMilestone } from "@modules/projects/planning";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

async function run(work: () => Promise<unknown>, ok: string, to?: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/projects", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

function projectFields(f: FormData): ProjectInput {
  return { name: str(f, "name"), customerId: str(f, "customerId"), managerId: str(f, "managerId"), description: str(f, "description"), startDate: str(f, "startDate"), endDate: str(f, "endDate"), billable: f.get("billable") === "on", hourlyRate: str(f, "hourlyRate") || "0", allocatedHours: str(f, "allocatedHours") };
}
function taskFields(f: FormData): Omit<TaskInput, "projectId"> {
  return { title: str(f, "title"), description: str(f, "description"), stageId: str(f, "stageId"), priority: str(f, "priority") ? Number(str(f, "priority")) : undefined, assigneeId: str(f, "assigneeId"), deadline: str(f, "deadline"), plannedHours: str(f, "plannedHours") };
}

export async function createProjectAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  const r = await run(async () => { id = (await createProject(s, projectFields(f))).id; }, "");
  if (r && !r.ok) return r;
  redirect(`/projects/${id}`);
}
export async function saveProjectAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateProject(s, str(f, "id"), projectFields(f)), t("Saved."));
}
export async function setProjectStateAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setProjectState(s, str(f, "id"), str(f, "state") === "closed" ? "closed" : "active"), t("Done."));
}
export async function deleteProjectAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteProject(s, str(f, "id")), t("Deleted."), "/projects");
}
export async function invoiceTimeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  let id = "";
  const r = await run(async () => { id = (await invoiceProjectTime(s, str(f, "id"), { taxRate: str(f, "taxRate") || "0" })).id; }, t("Invoice drafted."));
  if (r && !r.ok) return r;
  redirect(`/billing/${id}`);
}

export async function createTaskAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => createTask(s, { projectId: str(f, "projectId"), ...taskFields(f) }), t("Task added."));
}
export async function saveTaskAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateTask(s, str(f, "id"), taskFields(f)), t("Saved."));
}
export async function moveTaskAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await moveTask(s, str(f, "id"), str(f, "stageId")).catch(() => undefined);
  revalidatePath("/projects", "layout");
}
export async function cancelTaskAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => cancelTask(s, str(f, "id")), t("Task cancelled."));
}
export async function reopenTaskAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => reopenTask(s, str(f, "id")), t("Task reopened."));
}
export async function deleteTaskAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteTask(s, str(f, "id")), t("Deleted."), str(f, "back") || "/projects/tasks");
}

export async function logTimeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => logTime(s, { projectId: str(f, "projectId"), taskId: str(f, "taskId"), workDate: str(f, "workDate"), hours: str(f, "hours"), description: str(f, "description"), billable: str(f, "billable") === "" ? undefined : f.get("billable") === "on" }), t("Hours logged."));
}
export async function updateTimeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateTime(s, str(f, "id"), { hours: str(f, "hours"), description: str(f, "description") }), t("Saved."));
}
export async function deleteTimeAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await deleteTime(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/projects", "layout");
}

export async function saveStageAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveStage(s, { id: str(f, "id") || undefined, name: str(f, "name"), seq: str(f, "seq") ? Number(str(f, "seq")) : undefined, isDone: f.get("isDone") === "on", color: str(f, "color") }), t("Saved."));
}
export async function deleteStageAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteStage(s, str(f, "id")), t("Deleted."));
}

export async function addDependencyAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => addDependency(s, str(f, "id"), str(f, "waitsForId")), t("Saved."));
}
export async function removeDependencyAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => removeDependency(s, str(f, "id"), str(f, "waitsForId")), t("Removed."));
}
export async function setTaskMilestoneAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setTaskMilestone(s, str(f, "id"), str(f, "milestoneId") || null), t("Saved."));
}
export async function saveMilestoneAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveMilestone(s, { id: str(f, "id") || undefined, projectId: str(f, "projectId"), name: str(f, "name"), dueDate: str(f, "dueDate") }), t("Saved."));
}
export async function reachMilestoneAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setMilestoneReached(s, str(f, "id"), str(f, "reached") === "yes"), t("Saved."));
}
export async function deleteMilestoneAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteMilestone(s, str(f, "id")), t("Deleted."));
}

/** Dropping a card on another column of the board. */
export async function dragTaskAction(id: string, stageId: string): Promise<{ ok: boolean }> {
  const s = await requireSession();
  try {
    await moveTask(s, id, stageId);
  } catch {
    return { ok: false };
  }
  revalidatePath("/projects", "layout");
  return { ok: true };
}

export async function startTimerAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => startTimer(s, { projectId: str(f, "projectId"), taskId: str(f, "taskId") || undefined, description: str(f, "description") }), t("Timer started."));
}
export async function stopTimerAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await stopTimer(s).catch(() => undefined);
  revalidatePath("/projects", "layout");
}
export async function discardTimerAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await discardTimer(s).catch(() => undefined);
  revalidatePath("/projects", "layout");
}
