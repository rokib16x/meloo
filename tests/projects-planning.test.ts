import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDependency, deleteMilestone, listDependencies, listMilestones, removeDependency, saveMilestone, setMilestoneReached, setTaskMilestone } from "../modules/projects/planning";
import { createProject, createTask, getTask, listStages, moveTask } from "../modules/projects/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, ann: Ctx, reader: Ctx, p1: string, p2: string, done: string;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("projplan");
  await installModules(t, catalogue, ["projects"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Projects Manager"].map(id));
  ann = await newUser(t, "ann");
  reader = await newUser(t, "rae");
  await setUserRoles(boss, ann.userId, [id("Projects Team Member")]);
  await setUserRoles(boss, reader.userId, [id("Projects Reader")]);
  p1 = (await createProject(boss, { name: "Website" })).id;
  p2 = (await createProject(boss, { name: "App" })).id;
  done = (await listStages(boss)).find((s) => s.is_done)!.id;
});
afterAll(closePools);

describe("task dependencies", () => {
  it("keep a task from being finished while a task it waits for is open", async () => {
    const design = await createTask(boss, { projectId: p1, title: "Design" });
    const build = await createTask(boss, { projectId: p1, title: "Build" });
    await addDependency(ann, build.id, design.id);
    const d = await listDependencies(ann, build.id);
    expect(d.waitingFor.map((x) => x.title)).toEqual(["Design"]);
    expect((await listDependencies(ann, design.id)).blocking.map((x) => x.title)).toEqual(["Build"]);
    await expect(moveTask(ann, build.id, done)).rejects.toThrow(/Finish T-\d+ first/);
    await moveTask(ann, design.id, done);
    expect((await moveTask(ann, build.id, done)).state).toBe("done");
  });

  it("refuse loops, itself, other projects, and people who may not change the task", async () => {
    const a = await createTask(boss, { projectId: p1, title: "A" });
    const b = await createTask(boss, { projectId: p1, title: "B" });
    const c = await createTask(boss, { projectId: p1, title: "C" });
    const other = await createTask(boss, { projectId: p2, title: "Elsewhere" });
    await addDependency(boss, a.id, b.id);
    await addDependency(boss, b.id, c.id);
    await expect(addDependency(boss, c.id, a.id)).rejects.toThrow(/wait for each other/);
    await expect(addDependency(boss, a.id, a.id)).rejects.toThrow(/itself/);
    await expect(addDependency(boss, a.id, other.id)).rejects.toThrow(/same project/);
    await expect(addDependency(reader, a.id, c.id)).rejects.toBeInstanceOf(ForbiddenError);
    await removeDependency(boss, a.id, b.id);
    expect((await listDependencies(boss, a.id)).waitingFor).toEqual([]);
    await addDependency(boss, c.id, a.id); // no longer a loop
  });
});

describe("milestones", () => {
  it("group tasks with progress, can be reached, and keep their tasks when deleted", async () => {
    const m = await saveMilestone(boss, { projectId: p1, name: "Launch", dueDate: "2000-01-01" });
    expect(m).toMatchObject({ name: "Launch", tasks: 0, done: 0, late: true, reached_at: null });
    await expect(saveMilestone(boss, { projectId: p1, name: "Launch" })).rejects.toThrow(/already has a milestone/);
    await expect(saveMilestone(ann, { projectId: p1, name: "Mine" })).rejects.toBeInstanceOf(ForbiddenError);
    const t1 = await createTask(boss, { projectId: p1, title: "Ship" });
    const t2 = await createTask(boss, { projectId: p1, title: "Announce" });
    const foreign = await createTask(boss, { projectId: p2, title: "Not here" });
    await setTaskMilestone(ann, t1.id, m.id);
    await setTaskMilestone(ann, t2.id, m.id);
    await expect(setTaskMilestone(ann, foreign.id, m.id)).rejects.toThrow(/same project/);
    await moveTask(ann, t1.id, done);
    expect((await listMilestones(ann, p1)).find((x) => x.id === m.id)).toMatchObject({ tasks: 2, done: 1 });
    expect((await getTask(ann, t1.id)).milestone_name).toBe("Launch");
    await setMilestoneReached(boss, m.id, true);
    const reached = (await listMilestones(boss, p1)).find((x) => x.id === m.id)!;
    expect(reached.reached_at).not.toBeNull();
    expect(reached.late).toBe(false);
    await deleteMilestone(boss, m.id);
    expect((await listMilestones(boss, p1)).find((x) => x.id === m.id)).toBeUndefined();
    expect((await getTask(boss, t1.id)).milestone_id).toBeNull();
  });
});
