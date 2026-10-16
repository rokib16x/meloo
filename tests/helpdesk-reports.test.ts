import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeTicket, createTicket, respondToTicket, saveSla, ticketReport } from "../modules/helpdesk/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, nobody: Ctx;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("hdrep");
  await installModules(t, catalogue, ["helpdesk"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Helpdesk Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  nobody = await newUser(t, "nobody");
});
afterAll(closePools);

describe("helpdesk reports", () => {
  it("adds up tickets by team, stage, channel and priority with answer times and promises", async () => {
    await saveSla(boss, { name: "Answer in 2 hours", kind: "first_response", targetHours: "2" });
    const a = await createTicket(boss, { subject: "Cannot log in", priority: 2 });
    await createTicket(boss, { subject: "Slow page", priority: 0 });
    await respondToTicket(boss, a.id, "Try a reset.");
    await closeTicket(boss, a.id);

    const byTeam = await ticketReport(boss, { by: "team" });
    expect(byTeam).toHaveLength(1);
    expect(byTeam[0]).toMatchObject({ tickets: 2, open: 1, closed: 1, on_time: 1, late: 0 });
    expect(byTeam[0]!.avg_first_response_hours).not.toBeNull();
    expect(byTeam[0]!.avg_resolution_hours).not.toBeNull();
    expect((await ticketReport(boss, { by: "priority" })).map((r) => [r.key, r.tickets]).sort()).toEqual([["0", 1], ["2", 1]]);
    expect((await ticketReport(boss, { by: "channel", days: 30 })).map((r) => [r.key, r.tickets])).toEqual([["manual", 2]]);
    expect((await ticketReport(boss, { by: "stage" })).reduce((n, r) => n + r.tickets, 0)).toBe(2);
    expect((await ticketReport(boss, { by: "assignee" })).reduce((n, r) => n + r.tickets, 0)).toBe(2);
  });
  it("refuses people without access", async () => {
    await expect(ticketReport(nobody, { by: "team" })).rejects.toThrow();
  });
});
