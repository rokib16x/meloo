import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProject, createTask, listTime, listStages, setProjectState } from "../modules/projects/service";
import { currentTimer, discardTimer, startTimer, stopTimer } from "../modules/projects/timer";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { withTenant } from "../src/platform/db/tx";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, ann: Ctx, reader: Ctx;
let projectId: string, otherProjectId: string, taskId: string;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("timer");
  await installModules(t, catalogue, ["projects"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Projects Manager"].map(id));
  ann = await newUser(t, "ann");
  reader = await newUser(t, "rae");
  await setUserRoles(boss, ann.userId, [id("Projects Team Member")]);
  await setUserRoles(boss, reader.userId, [id("Projects Reader")]);
  projectId = (await createProject(boss, { name: "Fit-out" })).id;
  otherProjectId = (await createProject(boss, { name: "Other" })).id;
  const stage = (await listStages(boss))[0]!;
  taskId = (await createTask(boss, { projectId, title: "Paint", stageId: stage.id })).id;
});
afterAll(closePools);

const backdate = (ctx: Ctx, minutes: number) =>
  withTenant(ctx.tenantId, (tx) => tx.query("UPDATE timesheet_timer SET started_at = now() - ($2 || ' minutes')::interval WHERE user_id = $1", [ctx.userId, String(minutes)]));

describe("timer", () => {
  it("counts time and turns it into a timesheet line when stopped", async () => {
    expect(await currentTimer(ann)).toBeNull();
    const t = await startTimer(ann, { projectId, taskId, description: "Walls" });
    expect(t).toMatchObject({ project_name: "Fit-out", task_title: "Paint", description: "Walls" });
    await backdate(ann, 90);
    const hours = await stopTimer(ann);
    expect(Number(hours)).toBeCloseTo(1.5, 1);
    expect(await currentTimer(ann)).toBeNull();
    const lines = await listTime(ann, { mine: true });
    expect(lines.rows).toHaveLength(1);
    expect(lines.rows[0]).toMatchObject({ project_name: "Fit-out", task_title: "Paint", description: "Walls" });
  });

  it("keeps one timer per person: starting another logs the first", async () => {
    await startTimer(ann, { projectId });
    await backdate(ann, 30);
    await startTimer(ann, { projectId: otherProjectId });
    expect((await currentTimer(ann))?.project_name).toBe("Other");
    expect((await listTime(ann, { mine: true })).rows).toHaveLength(2);
    expect(await currentTimer(boss)).toBeNull();
  });

  it("can be thrown away without logging, and cannot be stopped when nothing runs", async () => {
    const before = (await listTime(ann, { mine: true })).rows.length;
    await discardTimer(ann);
    expect(await currentTimer(ann)).toBeNull();
    expect((await listTime(ann, { mine: true })).rows).toHaveLength(before);
    await expect(stopTimer(ann)).rejects.toBeInstanceOf(UserError);
  });

  it("refuses a closed project, a task from another project, and people who cannot log hours", async () => {
    await expect(startTimer(ann, { projectId: otherProjectId, taskId })).rejects.toBeInstanceOf(UserError);
    await setProjectState(boss, otherProjectId, "closed");
    await expect(startTimer(ann, { projectId: otherProjectId })).rejects.toBeInstanceOf(UserError);
    await expect(startTimer(reader, { projectId })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
