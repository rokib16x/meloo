import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handle } from "../src/platform/api/http";
import { createApiToken } from "../src/platform/api/tokens";
import { createEmployee } from "../modules/hr/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let W: string;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("expapi");
  await installModules(t, catalogue, ["expenses"]);
  const boss: Ctx = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "HR Officer", "Expenses Officer"].map((n) => roles.find((r) => r.name === n)!.id));
  await createEmployee(boss, { name: "Boss Person", userId: boss.userId });
  W = await createApiToken(boss, "w", "write");
});
afterAll(closePools);

const call = async (method: string, path: string, body?: unknown) => {
  const [p] = path.split("?");
  const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
  return { status: res.status, json: await res.json() };
};

describe("expenses over the API", () => {
  it("creates a draft claim and enforces the receipt rule and the state machine", async () => {
    const cats = (await call("GET", "expense-categories")).json.data;
    const c = await call("POST", "expenses", { categoryId: cats[0].id, description: "Courier", expenseDate: "2026-03-02", amount: "99.50" });
    expect(c.status).toBe(201);
    expect(c.json.data).toMatchObject({ number: "EXP-00001", state: "draft", amount: "99.50", categoryName: cats[0].name });
    const sub = await call("POST", `expenses/${c.json.data.id}/submit`);
    expect(sub.status).toBe(422);
    expect(sub.json.error.message).toMatch(/receipt/);
    expect((await call("POST", `expenses/${c.json.data.id}/approve`)).json.error.code).toBe("invalid_state");
    expect((await call("PATCH", `expenses/${c.json.data.id}`, { amount: "100" })).json.data.amount).toBe("100.00");
    expect((await call("GET", "expenses/aggregate?groupBy=state&measures=sum(amount)")).json.data).toEqual([{ state: "draft", sum_amount: "100.0000" }]);
  });
});
