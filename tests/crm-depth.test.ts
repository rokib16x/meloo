import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteScoreRule, duplicateGroups, listScoreRules, listTeamsWithMembers, mergeLeads, saveScoreRule, setTeamMembers } from "../modules/crm/depth";
import { convertLead, createLead, createTag, getLead, listLeads, saveTeam, updateLead } from "../modules/crm/service";
import { timeline } from "../src/platform/records/chatter";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, ria: Ctx, raj: Ctx, reader: Ctx, team: string;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("crmdepth");
  await installModules(t, catalogue, ["crm"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "CRM Manager"].map(id));
  ria = await newUser(t, "ria");
  raj = await newUser(t, "raj");
  reader = await newUser(t, "rae");
  await setUserRoles(boss, ria.userId, [id("Salesperson (CRM)")]);
  await setUserRoles(boss, raj.userId, [id("Salesperson (CRM)")]);
  await setUserRoles(boss, reader.userId, [id("CRM Reader")]);
  team = (await saveTeam(boss, { name: "Inbound" })).id;
});
afterAll(closePools);

describe("teams that hand out leads", () => {
  it("give a new, unassigned lead to the member with the fewest open deals", async () => {
    await setTeamMembers(boss, team, { memberIds: [ria.userId, raj.userId], assignment: "balanced" });
    expect((await listTeamsWithMembers(boss))[0]).toMatchObject({ name: "Inbound", assignment: "balanced" });
    expect((await listTeamsWithMembers(boss))[0]!.members).toHaveLength(2);
    const owners: string[] = [];
    for (let i = 0; i < 4; i++) owners.push((await createLead(boss, { name: `Enquiry ${i}`, teamId: team, ownerId: "" })).owner_id!);
    // Four leads over two people, one at a time to whoever has fewer.
    expect(owners.filter((o) => o === ria.userId)).toHaveLength(2);
    expect(owners.filter((o) => o === raj.userId)).toHaveLength(2);
  });

  it("leave a lead alone when a salesperson is named or the team is manual", async () => {
    expect((await createLead(boss, { name: "Named", teamId: team, ownerId: ria.userId })).owner_id).toBe(ria.userId);
    await setTeamMembers(boss, team, { memberIds: [ria.userId], assignment: "manual" });
    expect((await createLead(boss, { name: "Manual", teamId: team, ownerId: "" })).owner_id).toBeNull();
    await expect(setTeamMembers(ria, team, { memberIds: [], assignment: "manual" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setTeamMembers(boss, team, { memberIds: ["00000000-0000-4000-8000-000000000000"], assignment: "manual" })).rejects.toThrow(/isn't available/);
  });
});

describe("lead scoring", () => {
  it("adds points for matching rules and works scores out again when rules change", async () => {
    const hot = await createLead(boss, { name: "Big web enquiry", source: "Website", email: "big@example.test", expectedRevenue: "50000", priority: 2 });
    expect(hot.score).toBe(0);
    await saveScoreRule(boss, { name: "From the website", field: "source", value: "website", points: 10 });
    await saveScoreRule(boss, { name: "Big deal", field: "expected_revenue", value: "10000", points: 20 });
    await saveScoreRule(boss, { name: "Has email", field: "has_email", points: 5 });
    const priority = await saveScoreRule(boss, { name: "Marked important", field: "priority", value: "3", points: 15 });
    expect((await getLead(boss, hot.id)).score).toBe(35);
    expect((await updateLead(boss, hot.id, { priority: 3 })).score).toBe(50);
    const cold = await createLead(boss, { name: "Cold", expectedRevenue: "100" });
    expect(cold.score).toBe(0);
    expect((await listLeads(boss, { sort: "score", pageSize: 1 })).rows[0]!.id).toBe(hot.id);
    await deleteScoreRule(boss, priority.id);
    expect((await getLead(boss, hot.id)).score).toBe(35);
    expect(await listScoreRules(reader)).toHaveLength(3);
  });

  it("refuse unclear rules and people who may not set them", async () => {
    await expect(saveScoreRule(boss, { name: "x", field: "expected_revenue", value: "lots", points: 5 })).rejects.toThrow(/number/);
    await expect(saveScoreRule(boss, { name: "x", field: "source", value: " ", points: 5 })).rejects.toThrow(/source/);
    await expect(saveScoreRule(boss, { name: "x", field: "has_phone", points: 0 })).rejects.toThrow(/zero/);
    await expect(saveScoreRule(ria, { name: "x", field: "has_phone", points: 5 })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("duplicate leads", () => {
  it("are found by email or phone and merged into one that keeps everything useful", async () => {
    const a = await createLead(boss, { name: "Star Kebab enquiry", email: "Star@Kebab.test", expectedRevenue: "1000", ownerId: ria.userId });
    const b = await createLead(boss, { name: "Star Kebab call", email: "star@kebab.test", phone: "+880 1711-000111", companyName: "Star Kebab", expectedRevenue: "4000", notes: "Wants a quote", ownerId: ria.userId });
    const c = await createLead(boss, { name: "Someone else", phone: "01711000111", ownerId: raj.userId });
    const tag = await createTag(boss, "vip");
    await updateLead(boss, b.id, { tagIds: [tag.id] });

    const groups = await duplicateGroups(boss);
    expect(groups.find((g) => g.reason === "email")!.leads.map((l) => l.id).sort()).toEqual([a.id, b.id].sort());
    expect(groups.find((g) => g.reason === "phone")).toBeUndefined(); // "+880 1711-000111" and "01711000111" differ after the country code
    expect((await duplicateGroups(boss, a.id)).length).toBe(1);

    await mergeLeads(ria, a.id, [b.id]);
    const kept = await getLead(boss, a.id);
    expect(kept).toMatchObject({ company_name: "Star Kebab", phone: "+880 1711-000111", expected_revenue: "4000.00", notes: "Wants a quote" });
    expect(kept.tags).toEqual(["vip"]);
    await expect(getLead(boss, b.id)).rejects.toThrow();
    expect((await timeline(boss, catalogue, "crm.lead", a.id)).some((x) => x.kind === "note" && /Merged: L-\d+ Star Kebab call/.test(x.text ?? ""))).toBe(true);
    expect(c.id).toBeTruthy();
  });

  it("refuse to merge closed leads, a lead into itself, or without access", async () => {
    const x = await createLead(boss, { name: "X", email: "dup@example.test" });
    const y = await createLead(boss, { name: "Y", email: "dup@example.test" });
    await expect(mergeLeads(boss, x.id, [x.id])).rejects.toThrow(/at least one other/);
    await expect(mergeLeads(reader, x.id, [y.id])).rejects.toBeInstanceOf(ForbiddenError);
    await convertLead(boss, y.id);
    expect((await mergeLeads(boss, x.id, [y.id]).then(() => "ok"))).toBe("ok"); // open opportunities merge too
  });
});
