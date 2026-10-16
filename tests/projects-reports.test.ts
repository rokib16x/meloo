import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProject, createTask, logTime, moveTask, listStages, taskReport, timeReport } from "../modules/projects/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, nobody: Ctx;
const today = new Date().toISOString().slice(0, 10);
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("projrep");
  await installModules(t, catalogue, ["projects"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Projects Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  nobody = await newUser(t, "nobody");
});
afterAll(closePools);

describe("projects reports", () => {
  it("adds up tasks and hours by project, assignee, billing type and task", async () => {
    const p1 = await createProject(boss, { name: "Website" });
    const p2 = await createProject(boss, { name: "App" });
    const t1 = await createTask(boss, { projectId: p1.id, title: "Design", plannedHours: "10", assigneeId: boss.userId });
    await createTask(boss, { projectId: p1.id, title: "Build", plannedHours: "20", deadline: "2000-01-01" });
    await createTask(boss, { projectId: p2.id, title: "Spec" });
    const done = (await listStages(boss)).find((s) => s.is_done);
    if (done) await moveTask(boss, t1.id, done.id);
    await logTime(boss, { projectId: p1.id, taskId: t1.id, workDate: today, hours: "3", billable: true });
    await logTime(boss, { projectId: p2.id, workDate: today, hours: "2", billable: false });

    const byProject = await taskReport(boss, "project");
    expect(byProject.map((r) => [r.label, r.tasks])).toEqual([["Website", 2], ["App", 1]]);
    expect(byProject[0]).toMatchObject({ planned: "30.00", logged: "3.00", overdue: 1 });
    const byAssignee = await taskReport(boss, "assignee");
    expect(byAssignee).toHaveLength(2);
    expect(byAssignee.map((r) => r.label)).toContain("-");
    expect((await taskReport(boss, "state")).reduce((n, r) => n + r.tasks, 0)).toBe(3);

    const billing = await timeReport(boss, { by: "billing" });
    expect(Object.fromEntries(billing.map((r) => [r.label, r.hours]))).toEqual({ billable: "3.00", "non-billable": "2.00" });
    expect((await timeReport(boss, { by: "project", days: 30 })).map((r) => [r.label, r.hours])).toEqual([["Website", "3.00"], ["App", "2.00"]]);
    expect((await timeReport(boss, { by: "task" })).map((r) => r.label).sort()).toEqual(["-", "Design"]);
    expect((await timeReport(boss, { by: "employee" }))[0]!.unbilled).toBe("3.00");
  });
  it("refuses people without access", async () => {
    await expect(taskReport(nobody, "project")).rejects.toThrow();
    await expect(timeReport(nobody, { by: "project" })).rejects.toThrow();
  });
});
