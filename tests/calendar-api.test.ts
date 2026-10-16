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
  const t = await newTenant("calapi");
  await installModules(t, catalogue, ["calendar"]);
  const boss: Ctx = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Calendar Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  W = await createApiToken(boss, "w", "write");
});
afterAll(closePools);

const call = async (method: string, path: string, body?: unknown) => {
  const [p] = path.split("?");
  const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
  return { status: res.status, json: await res.json() };
};

describe("meetings over the API", () => {
  it("creates, lists, changes and deletes a meeting", async () => {
    const c = await call("POST", "calendar-events", { title: "Supplier call", startsAt: "2030-06-01T10:00:00Z", endsAt: "2030-06-01T11:00:00Z", location: "Phone" });
    expect(c.status).toBe(201);
    expect(c.json.data).toMatchObject({ title: "Supplier call", visibility: "everyone", organizerName: expect.any(String) });
    const id = c.json.data.id;
    expect((await call("GET", "calendar-events")).json.total).toBe(1);
    expect((await call("PATCH", `calendar-events/${id}`, { title: "Supplier call (moved)" })).json.data.title).toBe("Supplier call (moved)");
    expect((await call("POST", "calendar-events", { title: "Backwards", startsAt: "2030-06-02T12:00:00Z", endsAt: "2030-06-02T11:00:00Z" })).status).toBe(422);
    expect((await call("DELETE", `calendar-events/${id}`)).status).toBe(200);
    expect((await call("GET", "calendar-events")).json.total).toBe(0);
  });
});
