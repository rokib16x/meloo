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
  const t = await newTenant("hdapi");
  await installModules(t, catalogue, ["helpdesk"]);
  const boss: Ctx = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Helpdesk Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  W = await createApiToken(boss, "w", "write");
});
afterAll(closePools);

const call = async (method: string, path: string, body?: unknown) => {
  const [p] = path.split("?");
  const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
  return { status: res.status, json: await res.json() };
};

describe("helpdesk over the API", () => {
  it("opens a ticket with promised times, answers it, and closes it", async () => {
    await call("POST", "sla-policies", { name: "Answer in 2 hours", kind: "first_response", targetHours: "2" });
    const tk = await call("POST", "tickets", { subject: "Cannot log in", priority: 2 });
    expect(tk.status).toBe(201);
    expect(tk.json.data).toMatchObject({ number: "TK-00001", stageName: "New", teamName: "Customer care", isClosed: false });
    expect(tk.json.data.firstResponseDue).toBeTruthy();
    const id = tk.json.data.id;
    const r = await call("POST", `tickets/${id}/respond`, { body: "Try resetting your password." });
    expect(r.json.data.firstResponseAt).toBeTruthy();
    expect(r.json.data.stageName).toBe("In progress");
    expect((await call("POST", `tickets/${id}/respond`, { body: " " })).status).toBe(422);
    const closed = await call("POST", `tickets/${id}/close`);
    expect(closed.json.data).toMatchObject({ isClosed: true, stageName: "Solved" });
    expect((await call("GET", "tickets?filter[isClosed]=true")).json.total).toBe(1);
    expect((await call("GET", "tickets/aggregate?groupBy=teamId&measures=count")).json.data[0].count).toBe(1);
  });
});
