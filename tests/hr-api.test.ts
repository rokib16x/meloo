import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handle } from "../src/platform/api/http";
import { createApiToken } from "../src/platform/api/tokens";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { createEmployee } from "../modules/hr/service";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let W: string, boss: Ctx;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("hrapi");
  await installModules(t, catalogue, ["hr"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "HR Officer"].map((n) => roles.find((r) => r.name === n)!.id));
  await createEmployee(boss, { name: "Boss Person", userId: boss.userId });
  W = await createApiToken(boss, "w", "write");
});
afterAll(closePools);

const call = async (method: string, path: string, body?: unknown) => {
  const [p] = path.split("?");
  const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
  return { status: res.status, json: await res.json() };
};

describe("people over the API", () => {
  it("creates an employee and moves them through leave and rejoin", async () => {
    const dept = await call("POST", "departments", { name: "Sales" });
    const e = await call("POST", "employees", { name: "Api Person", departmentId: dept.json.data.id, workEmail: "api@example.test" });
    expect(e.status).toBe(201);
    expect(e.json.data).toMatchObject({ number: "E-00002", departmentName: "Sales", state: "active" });
    expect((await call("POST", `employees/${e.json.data.id}/rejoin`)).json.error.code).toBe("invalid_state");
    expect((await call("POST", `employees/${e.json.data.id}/leave`, { on: "2026-12-31" })).json.data).toMatchObject({ state: "left", leftOn: "2026-12-31" });
    expect((await call("GET", "employees?filter[state]=left&expand=department")).json.data[0].department).toMatchObject({ name: "Sales" });
  });
  it("requests time off for the token's owner and decides it with a reason", async () => {
    const types = (await call("GET", "leave-types")).json.data;
    const sick = types.find((x: { name: string }) => x.name === "Sick leave").id;
    const r = await call("POST", "leave-requests", { typeId: sick, dateFrom: "2030-03-03", dateTo: "2030-03-03", reason: "Flu" });
    expect(r.status).toBe(201);
    expect(r.json.data).toMatchObject({ state: "requested", number: "TO-00001", days: "1.00" });
    // The officer is also the employee, so deciding their own request is refused; the error is a plain validation error.
    const own = await call("POST", `leave-requests/${r.json.data.id}/approve`);
    expect(own.status).toBe(422);
    expect(own.json.error.message).toMatch(/your own/);
    expect((await call("POST", `leave-requests/${r.json.data.id}/cancel`)).json.data.state).toBe("cancelled");
    expect((await call("GET", "leave-requests/aggregate?groupBy=state&measures=count")).json.data).toEqual([{ state: "cancelled", count: 1 }]);
  });
});
