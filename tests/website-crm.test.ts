import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listLeads, saveTeam } from "../modules/crm/service";
import { saveScoreRule, setTeamMembers } from "../modules/crm/depth";
import { saveSettings, sendContactMessage } from "../modules/website/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, rep: Ctx;

beforeAll(async () => {
  await freshDb();
  t = await newTenant("webcrm");
  await installModules(t, catalogue, ["website", "crm"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Website Manager", "CRM Manager"].map(id));
  rep = await newUser(t, "rep");
  await setUserRoles(boss, rep.userId, [id("CRM Manager")]);
  await saveSettings(boss, { siteTitle: "Demo Bakery", isLive: true });
});
afterAll(closePools);

describe("website messages become leads", () => {
  it("installs on its own when Website and CRM are both present", async () => {
    const on = await withTenant(t, async (tx) => (await tx.query("SELECT module FROM module_state WHERE state = 'installed'")).rows.map((r) => r.module as string));
    expect(on).toContain("website_crm");
  });

  it("makes an unassigned lead from the contact form, with the visitor's details and source", async () => {
    await sendContactMessage(t, { name: "Nadia Rahman", email: "nadia@cafe.test", message: "Do you do wedding cakes?" });
    const { rows } = await listLeads(boss, {});
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Website enquiry from Nadia Rahman", kind: "lead", source: "website", email: "nadia@cafe.test", owner_id: null });
  });

  it("hands the lead to the team member with the fewest open deals when the team does that, and scores it", async () => {
    const team = await saveTeam(boss, { name: "Web sales" });
    await setTeamMembers(boss, team.id, { memberIds: [rep.userId], assignment: "balanced" });
    await saveScoreRule(boss, { name: "From the website", field: "source", value: "website", points: 10 });
    await sendContactMessage(t, { name: "Karim", email: "karim@shop.test", message: "Price list please" });
    const lead = (await listLeads(boss, {})).rows.find((l) => l.contact_name === "Karim")!;
    expect(lead).toMatchObject({ owner_id: rep.userId, team_id: team.id, score: 10 });
  });
});
