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
  const t = await newTenant("crmapi");
  await installModules(t, catalogue, ["crm"]);
  const boss: Ctx = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "CRM Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  W = await createApiToken(boss, "w", "write");
});
afterAll(closePools);

const call = async (method: string, path: string, body?: unknown) => {
  const [p] = path.split("?");
  const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
  return { status: res.status, json: await res.json() };
};

describe("crm over the API", () => {
  it("runs a lead through its life with actions that respect state", async () => {
    const stages = (await call("GET", "crm-stages?sort=seq")).json.data;
    expect(stages.map((s: { name: string }) => s.name)[0]).toBe("New");
    const made = await call("POST", "leads", { name: "Acme", expectedRevenue: "1200.50", email: "a@acme.test" });
    expect(made.status).toBe(201);
    const id = made.json.data.id;
    expect(made.json.data).toMatchObject({ kind: "lead", state: "open", number: "L-00001", weightedRevenue: "120.05" });
    expect((await call("POST", `leads/${id}/win`)).json.error.message).toMatch(/opportunit/i);
    const conv = await call("POST", `leads/${id}/convert`, {});
    expect(conv.json.data).toMatchObject({ kind: "opportunity", stageName: "New" });
    const moved = await call("PATCH", `leads/${id}`, { stageId: stages[2].id });
    expect(moved.json.data).toMatchObject({ stageName: "Proposal sent", probability: "60.00" });
    const lost = await call("POST", `leads/${id}/lose`, { reasonId: (await call("GET", "lost-reasons")).json.data[0].id });
    expect(lost.json.data.state).toBe("lost");
    expect((await call("POST", `leads/${id}/lose`)).json.error.code).toBe("invalid_state");
    expect((await call("POST", `leads/${id}/restore`)).json.data.state).toBe("open");
    const agg = await call("GET", "leads/aggregate?groupBy=state&measures=sum(expectedRevenue),count");
    expect(agg.json.data).toEqual([{ state: "open", sum_expectedRevenue: "1200.5000", count: 1 }]);
    expect((await call("GET", "leads?filter[kind]=opportunity&expand=stage&sort=-expectedRevenue")).json.total).toBe(1);
  });
  it("manages setup records", async () => {
    const stage = await call("POST", "crm-stages", { name: "Contract", probability: 90 });
    expect(stage.status).toBe(201);
    expect((await call("PATCH", `crm-stages/${stage.json.data.id}`, { probability: 95 })).json.data.probability).toBe("95.00");
    expect((await call("DELETE", `crm-stages/${stage.json.data.id}`)).json.data.deleted).toBe(true);
    const team = await call("POST", "sales-teams", { name: "Dhaka" });
    expect(team.json.data.name).toBe("Dhaka");
  });
});
