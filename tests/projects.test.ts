import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import {
  cancelTask, createProject, createTask, deleteProject, deleteStage, deleteTask, deleteTime, getProject, getTask, listProjects, listStages, listTasks, listTime, logTime, moveTask,
  projectStats, reopenTask, saveStage, setProjectState, taskBoard, updateProject, updateTask, updateTime, weekGrid,
} from "../modules/projects/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, ann: Ctx, bob: Ctx, reader: Ctx, nobody: Ctx;
let customer: string;
let stages: { id: string; name: string; is_done: boolean }[];
const day = (n: number) => new Date(Date.UTC(2026, 2, 2 + n)).toISOString().slice(0, 10); // 2026-03-02 is a Monday

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("proj");
  await installModules(t, catalogue, ["projects"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Projects Manager", "Contacts Manager"].map(id));
  ann = await newUser(t, "ann");
  bob = await newUser(t, "bob");
  reader = await newUser(t, "rae");
  nobody = await newUser(t, "nobody");
  await setUserRoles(boss, ann.userId, [id("Projects Team Member")]);
  await setUserRoles(boss, bob.userId, [id("Projects Team Member")]);
  await setUserRoles(boss, reader.userId, [id("Projects Reader")]);
  customer = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
  stages = await listStages(boss);
});
afterAll(closePools);

describe("projects and stages", () => {
  it("come with usual stages, and only a manager changes them", async () => {
    expect(stages.map((s) => [s.name, s.is_done])).toEqual([["To do", false], ["In progress", false], ["In review", false], ["Done", true]]);
    await expect(saveStage(ann, { name: "Sneaky" })).rejects.toBeInstanceOf(ForbiddenError);
    const colored = await saveStage(boss, { name: "Colourful", color: "ok" });
    expect(colored.color).toBe("ok");
    expect((await listStages(boss)).find((x) => x.id === colored.id)?.color).toBe("ok");
    await expect(saveStage(boss, { id: colored.id, name: "Colourful", color: "pink" })).rejects.toThrow();
    expect((await saveStage(boss, { id: colored.id, name: "Colourful", color: "" })).color).toBeNull();
    await deleteStage(boss, colored.id);
    const extra = await saveStage(boss, { name: "Blocked" });
    expect(extra.seq).toBe(50);
    await deleteStage(boss, extra.id);
    await expect(saveStage(boss, { name: "To do" })).rejects.toBeInstanceOf(UserError);
  });

  it("are numbered, managed by their creator, and can be closed and reopened", async () => {
    const p = await createProject(boss, { name: "Kitchen fit-out", customerId: customer, billable: true, hourlyRate: "1500", allocatedHours: "100" });
    expect(p).toMatchObject({ number: "PRJ-00001", manager_id: boss.userId, state: "active", hourly_rate: "1500.00", allocated_hours: "100.00" });
    await expect(createProject(ann, { name: "Nope" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createProject(boss, { name: "" })).rejects.toBeInstanceOf(UserError);
    await expect(createProject(boss, { name: "x", startDate: "2026-03-10", endDate: "2026-03-01" })).rejects.toThrow();
    const closed = await setProjectState(boss, p.id, "closed");
    expect(closed.state).toBe("closed");
    await expect(updateProject(boss, p.id, { name: "Renamed" })).rejects.toThrow("closed");
    await expect(createTask(boss, { projectId: p.id, title: "x" })).rejects.toThrow("closed");
    await setProjectState(boss, p.id, "active");
    await updateProject(boss, p.id, { description: "Big job" });
    expect((await getProject(boss, p.id)).description).toBe("Big job");
  });
});

describe("tasks", () => {
  let project: string, t1: string;
  beforeAll(async () => { project = (await createProject(boss, { name: "Website" })).id; });

  it("start in the first stage, and a done stage finishes them", async () => {
    const t = await createTask(ann, { projectId: project, title: "Design homepage", plannedHours: "8", assigneeId: ann.userId, priority: 2, deadline: "2020-01-01" });
    t1 = t.id;
    expect(t).toMatchObject({ number: "T-00001", stage_id: stages[0]!.id, state: "open", planned_hours: "8.00" });
    const done = await moveTask(ann, t1, stages[3]!.id);
    expect(done.state).toBe("done");
    expect((await moveTask(ann, t1, stages[1]!.id)).state).toBe("open");
    await expect(createTask(reader, { projectId: project, title: "no" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("cancel and reopen, and sub-tasks stay inside their project", async () => {
    const other = (await createProject(boss, { name: "Other" })).id;
    const child = await createTask(ann, { projectId: project, title: "Pick colours", parentId: t1 });
    await expect(createTask(ann, { projectId: other, title: "Wrong", parentId: t1 })).rejects.toThrow("same project");
    await expect(updateTask(ann, t1, { parentId: t1 })).rejects.toThrow("own parent");
    await cancelTask(ann, child.id);
    await expect(cancelTask(ann, child.id)).rejects.toBeInstanceOf(UserError);
    await expect(updateTask(ann, child.id, { title: "x" })).rejects.toThrow("cancelled");
    expect((await reopenTask(ann, child.id)).state).toBe("open");
    await expect(deleteTask(ann, t1)).rejects.toBeInstanceOf(ForbiddenError); // only managers delete
    await expect(deleteTask(boss, t1)).rejects.toThrow("sub-tasks"); // it has a sub-task
  });

  it("are listed with filters and counted on a board", async () => {
    await createTask(boss, { projectId: project, title: "Write copy", priority: 3 });
    expect((await listTasks(ann, { mine: true })).rows.map((r) => r.title)).toEqual(["Design homepage"]);
    expect((await listTasks(ann, { overdue: true })).rows.map((r) => r.title)).toEqual(["Design homepage"]);
    expect((await listTasks(ann, { unassigned: true, q: "copy" })).total).toBe(1);
    expect((await listTasks(ann, { priority: 3 })).rows[0]!.title).toBe("Write copy");
    const board = await taskBoard(ann, { projectId: project });
    expect(board.map((c) => [c.stage.name, c.tasks.length])).toEqual([["To do", 2], ["In progress", 1], ["In review", 0], ["Done", 0]]);
    expect((await getTask(ann, t1)).stage_name).toBe("In progress");
    await expect(listTasks(nobody)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("timesheets", () => {
  let project: string, task: string;
  beforeAll(async () => {
    project = (await createProject(boss, { name: "Billable job", billable: true, hourlyRate: "1000", allocatedHours: "40" })).id;
    task = (await createTask(boss, { projectId: project, title: "Build" })).id;
  });

  it("log hours for yourself against a project and one of its tasks", async () => {
    const l = await logTime(ann, { projectId: project, taskId: task, workDate: day(0), hours: "3.5", description: "Framing" });
    expect(l).toMatchObject({ user_id: ann.userId, hours: "3.50", billable: true, invoice_id: null });
    const otherProject = (await createProject(boss, { name: "Elsewhere" })).id;
    await expect(logTime(ann, { projectId: otherProject, taskId: task, workDate: day(0), hours: "1" })).rejects.toThrow("doesn't belong");
    await expect(logTime(ann, { projectId: project, workDate: day(0), hours: "0" })).rejects.toBeInstanceOf(UserError);
    await expect(logTime(ann, { projectId: project, workDate: day(0), hours: "25" })).rejects.toBeInstanceOf(UserError);
    await expect(logTime(reader, { projectId: project, workDate: day(0), hours: "1" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("cannot pass 24 hours in a day", async () => {
    await logTime(bob, { projectId: project, workDate: day(1), hours: "20" });
    await expect(logTime(bob, { projectId: project, workDate: day(1), hours: "5" })).rejects.toThrow("more than 24");
    await logTime(bob, { projectId: project, workDate: day(1), hours: "4" });
  });

  it("are private to their owner, while a manager sees everyone's", async () => {
    expect((await listTime(ann)).rows.every((r) => r.user_id === ann.userId)).toBe(true);
    expect((await listTime(ann)).total).toBe(1);
    expect((await listTime(bob)).hours).toBe("24.00");
    const all = await listTime(boss);
    expect(all.total).toBe(3);
    expect(all.hours).toBe("27.50");
  });

  it("can be corrected by their owner but not by someone else", async () => {
    const mine = (await listTime(ann)).rows[0]!;
    await expect(updateTime(bob, mine.id, { hours: "1" })).rejects.toThrow();
    const fixed = await updateTime(ann, mine.id, { hours: "4", billable: false });
    expect(fixed).toMatchObject({ hours: "4.00", billable: false });
    await updateTime(ann, mine.id, { hours: "3.5", billable: true });
    await expect(updateTime(ann, mine.id, { hours: "30" })).rejects.toBeInstanceOf(UserError);
    const extra = await logTime(ann, { projectId: project, workDate: day(2), hours: "1" });
    await deleteTime(ann, extra.id);
    expect((await listTime(boss)).total).toBe(3);
  });

  it("add up in a week grid by project, task and day", async () => {
    await logTime(ann, { projectId: project, taskId: task, workDate: day(2), hours: "2" });
    await logTime(ann, { projectId: project, workDate: day(2), hours: "1.25" });
    const g = await weekGrid(ann, day(0));
    expect(g.days[0]).toBe(day(0));
    expect(g.rows.map((r) => [r.task_title, r.days.join(","), r.total])).toEqual([
      [null, "0.00,0.00,1.25,0.00,0.00,0.00,0.00", "1.25"],
      ["Build", "3.50,0.00,2.00,0.00,0.00,0.00,0.00", "5.50"],
    ]);
    expect(g.dayTotals).toEqual(["3.50", "0.00", "3.25", "0.00", "0.00", "0.00", "0.00"]);
    expect(g.total).toBe("6.75");
    expect((await weekGrid(boss, day(0), bob.userId)).total).toBe("24.00");
    await expect(weekGrid(ann, "soon")).rejects.toBeInstanceOf(UserError);
  });

  it("add up per project: hours, what is not invoiced yet, and progress against the allocation", async () => {
    const s = await projectStats(boss, project);
    expect(s).toMatchObject({ hours_logged: "30.75", billable_hours: "30.75", unbilled_hours: "30.75", unbilled_amount: "30750.00", allocated_hours: "40.00", remaining_hours: "9.25", progress: "76.9" });
    const row = (await listProjects(boss, { q: "Billable" })).rows[0]!;
    expect(row).toMatchObject({ open_tasks: 1, hours_logged: "30.75", unbilled_amount: "30750.00" });
  });

  it("hold a project back from deletion once it has tasks or hours", async () => {
    await expect(deleteProject(boss, project)).rejects.toThrow("tasks or hours");
    const empty = await createProject(boss, { name: "Empty" });
    await deleteProject(boss, empty.id);
  });
});
