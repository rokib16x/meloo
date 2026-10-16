import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handle } from "../src/platform/api/http";
import { createApiToken } from "../src/platform/api/tokens";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let W: string;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("projapi");
  await installModules(t, catalogue, ["projects"]);
  const boss: Ctx = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Projects Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  W = await createApiToken(boss, "w", "write");
});
afterAll(closePools);

const call = async (method: string, path: string, body?: unknown) => {
  const [p] = path.split("?");
  const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
  return { status: res.status, json: await res.json() };
};

describe("projects over the API", () => {
  it("creates a project, a task, moves it and logs hours", async () => {
    const stages = (await call("GET", "task-stages?sort=seq")).json.data;
    const p = await call("POST", "projects", { name: "API project", billable: true, hourlyRate: "500" });
    expect(p.status).toBe(201);
    expect(p.json.data).toMatchObject({ number: "PRJ-00001", state: "active", hourlyRate: "500.00" });
    const t = await call("POST", "tasks", { projectId: p.json.data.id, title: "First task", plannedHours: "4" });
    expect(t.json.data).toMatchObject({ number: "T-00001", state: "open", stageName: "To do", projectName: "API project" });
    const moved = await call("POST", `tasks/${t.json.data.id}/move`, { stageId: stages[3].id });
    expect(moved.json.data).toMatchObject({ state: "done", stageName: "Done" });
    expect((await call("POST", `tasks/${t.json.data.id}/move`, { stageId: stages[0].id })).json.data.state).toBe("open");
    const log = await call("POST", "timesheets", { projectId: p.json.data.id, taskId: t.json.data.id, workDate: "2026-03-02", hours: "2.5", description: "API work" });
    expect(log.status).toBe(201);
    expect(log.json.data).toMatchObject({ hours: "2.50", billable: true });
    const agg = await call("GET", "timesheets/aggregate?groupBy=projectId&measures=sum(hours),count");
    expect(agg.json.data[0]).toMatchObject({ sum_hours: "2.5000", count: 1 });
    expect((await call("GET", "tasks?filter[state]=open&expand=project")).json.data[0].project).toMatchObject({ name: "API project" });
  });
  it("closing a project blocks new tasks, and the state machine is enforced", async () => {
    const p = (await call("GET", "projects")).json.data[0].id;
    expect((await call("POST", `projects/${p}/reopen`)).json.error.code).toBe("invalid_state");
    expect((await call("POST", `projects/${p}/close`)).json.data.state).toBe("closed");
    expect((await call("POST", "tasks", { projectId: p, title: "late" })).status).toBe(422);
    expect((await call("PATCH", "task-stages/" + (await call("GET", "task-stages")).json.data[0].id, { seq: 5 })).json.data.seq).toBe(5);
  });
});
