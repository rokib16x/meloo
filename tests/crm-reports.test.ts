import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { convertLead, createLead, leadSummary, loseLead, winLead } from "../modules/crm/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("crmrep");
  await installModules(t, catalogue, ["crm"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "CRM Manager"].map((n) => roles.find((r) => r.name === n)!.id));
});
afterAll(closePools);

describe("the reports behind the CRM Reporting menu", () => {
  it("group open deals for the forecast and pipeline, open leads by source, and won against lost", async () => {
    const lead = await createLead(boss, { name: "Web enquiry", source: "website", expectedRevenue: "1000" });
    const deal = await convertLead(boss, (await createLead(boss, { name: "Big deal", source: "referral", expectedRevenue: "5000", expectedClose: "2030-03-15" })).id);
    const won = await convertLead(boss, (await createLead(boss, { name: "Done deal", expectedRevenue: "2000" })).id);
    const lost = await convertLead(boss, (await createLead(boss, { name: "Lost deal", expectedRevenue: "700" })).id);
    await winLead(boss, won.id);
    await loseLead(boss, lost.id);
    expect(lead.kind).toBe("lead");
    expect(deal.kind).toBe("opportunity");

    const forecast = await leadSummary(boss, "month", { kind: "opportunity", states: ["open"] });
    expect(forecast).toEqual([{ key: "2030-03", label: "2030-03", count: 1, revenue: "5000.00", weighted: expect.any(String) }]);
    const pipeline = await leadSummary(boss, "stage", { kind: "opportunity", states: ["open"] });
    expect(pipeline.reduce((n, r) => n + r.count, 0)).toBe(1);
    const leads = await leadSummary(boss, "source", { kind: "lead", states: ["open"] });
    expect(leads.map((r) => [r.key, r.count])).toEqual([["website", 1]]);
    const outcome = await leadSummary(boss, "state", { states: ["won", "lost"] });
    expect(Object.fromEntries(outcome.map((r) => [r.key, r.revenue]))).toEqual({ won: "2000.00", lost: "700.00" });
  });
});
