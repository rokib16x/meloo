import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listParties } from "../modules/contacts/service";
import {
  convertLead, createLead, createTag, crmStats, deleteLead, deleteStage, getLead, leadSummary, listLeads, listLostReasons, listStages, loseLead, moveStage,
  pipelineBoard, restoreLead, saveStage, updateLead, winLead,
} from "../modules/crm/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let t: string;
let boss: Ctx, rep: Ctx, reader: Ctx, nobody: Ctx;
let stages: { id: string; name: string; probability: string }[];

beforeAll(async () => {
  await freshDb();
  t = await newTenant("crm");
  await installModules(t, catalogue, ["crm"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "CRM Manager"].map(id));
  rep = await newUser(t, "ria");
  reader = await newUser(t, "rae");
  nobody = await newUser(t, "nobody");
  await setUserRoles(boss, rep.userId, [id("Salesperson (CRM)")]);
  await setUserRoles(boss, reader.userId, [id("CRM Reader")]);
  stages = await listStages(boss);
});
afterAll(closePools);

describe("setup", () => {
  it("installs with a usual pipeline and lost reasons, and contacts comes with it", async () => {
    expect(stages.map((s) => s.name)).toEqual(["New", "Qualified", "Proposal sent", "Negotiation"]);
    expect(stages.map((s) => s.probability)).toEqual(["10.00", "30.00", "60.00", "80.00"]);
    expect((await listLostReasons(boss)).length).toBe(5);
    expect((await listParties(boss)).total).toBe(0);
  });
  it("lets a manager add and reorder stages but not a salesperson", async () => {
    const s = await saveStage(boss, { name: "Contract", probability: 90 });
    expect(s.seq).toBe(50);
    await expect(saveStage(rep, { name: "Sneaky" })).rejects.toBeInstanceOf(ForbiddenError);
    const colored = await saveStage(boss, { name: "Colourful", color: "ok" });
    expect(colored.color).toBe("ok");
    expect((await listStages(boss)).find((x) => x.id === colored.id)?.color).toBe("ok");
    await expect(saveStage(boss, { id: colored.id, name: "Colourful", color: "pink" })).rejects.toThrow();
    expect((await saveStage(boss, { id: colored.id, name: "Colourful", color: "" })).color).toBeNull();
    await deleteStage(boss, colored.id);
    await saveStage(boss, { id: s.id, name: "Contract out", seq: 25 });
    expect((await listStages(boss)).map((x) => x.name)).toEqual(["New", "Qualified", "Contract out", "Proposal sent", "Negotiation"]);
    await deleteStage(boss, s.id);
    await expect(saveStage(boss, { name: "New" })).rejects.toBeInstanceOf(UserError);
  });
});

describe("leads become opportunities and are won or lost", () => {
  let leadId: string;
  it("creates a numbered lead owned by its creator and validates input", async () => {
    const l = await createLead(rep, { name: "Star Kebab enquiry", email: "star@kebab.test", companyName: "Star Kebab", expectedRevenue: "15000", source: "website" });
    leadId = l.id;
    expect(l).toMatchObject({ kind: "lead", state: "open", owner_id: rep.userId, stage_id: null, expected_revenue: "15000.00" });
    expect(l.number).toBe("L-00001");
    await expect(createLead(rep, { name: "" })).rejects.toBeInstanceOf(UserError);
    await expect(createLead(rep, { name: "x", email: "nope" })).rejects.toBeInstanceOf(UserError);
    await expect(createLead(rep, { name: "x", expectedRevenue: "-5" })).rejects.toBeInstanceOf(UserError);
    await expect(createLead(reader, { name: "No rights" })).rejects.toBeInstanceOf(ForbiddenError);
  });
  it("a lead cannot take a stage or be won until it is converted", async () => {
    await expect(moveStage(rep, leadId, stages[1]!.id)).rejects.toBeInstanceOf(UserError);
    await expect(winLead(rep, leadId)).rejects.toBeInstanceOf(UserError);
  });
  it("converts to an opportunity in the first stage with that stage's probability, and can make the contact", async () => {
    const o = await convertLead(rep, leadId, { createContact: true });
    expect(o).toMatchObject({ kind: "opportunity", stage_id: stages[0]!.id, probability: "10.00" });
    expect(o.contact_id).toBeTruthy();
    const contacts = await listParties(boss, { q: "Star Kebab" });
    expect(contacts.rows[0]).toMatchObject({ name: "Star Kebab", is_customer: true, email: "star@kebab.test" });
    await expect(convertLead(rep, leadId)).rejects.toBeInstanceOf(UserError);
  });
  it("moving stage sets the probability unless one is given, and tags are replaced", async () => {
    const tag = await createTag(rep, "Restaurant");
    const m = await moveStage(rep, leadId, stages[2]!.id);
    expect(m.probability).toBe("60.00");
    const keep = await updateLead(rep, leadId, { stageId: stages[3]!.id, probability: "55" });
    expect(keep.probability).toBe("55.00");
    await updateLead(rep, leadId, { tagIds: [tag.id], priority: 2, ownerId: boss.userId });
    const row = await getLead(boss, leadId);
    expect(row).toMatchObject({ tags: ["Restaurant"], priority: 2, owner_name: expect.any(String), stage_name: "Negotiation", weighted: "8250.00" });
  });
  it("wins a deal and then refuses to change it until restored", async () => {
    const w = await winLead(rep, leadId);
    expect(w).toMatchObject({ state: "won", probability: "100.00" });
    expect(w.closed_at).toBeTruthy();
    await expect(updateLead(rep, leadId, { name: "Renamed" })).rejects.toBeInstanceOf(UserError);
    await expect(winLead(rep, leadId)).rejects.toBeInstanceOf(UserError);
    const back = await restoreLead(rep, leadId);
    expect(back).toMatchObject({ state: "open", closed_at: null, probability: "80.00" });
  });
  it("loses a deal with a reason", async () => {
    const reason = (await listLostReasons(boss)).find((r) => r.name === "Too expensive")!;
    const l = await createLead(rep, { name: "Burger Barn", kind: "opportunity", expectedRevenue: "4000" });
    expect(l).toMatchObject({ kind: "opportunity", stage_id: stages[0]!.id });
    const lost = await loseLead(rep, l.id, reason.id);
    expect(lost).toMatchObject({ state: "lost", probability: "0.00", lost_reason_id: reason.id });
    expect((await getLead(boss, l.id)).lost_reason).toBe("Too expensive");
    await expect(loseLead(rep, l.id)).rejects.toBeInstanceOf(UserError);
  });
  it("only a manager deletes, and a reader changes nothing", async () => {
    const l = await createLead(rep, { name: "Temp" });
    await expect(deleteLead(rep, l.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(winLead(reader, l.id)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteLead(boss, l.id);
    await expect(getLead(boss, l.id)).rejects.toThrow();
    await expect(listLeads(nobody)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("the pipeline and its figures", () => {
  it("adds up each stage in the database with exact money", async () => {
    await createLead(boss, { name: "A", kind: "opportunity", expectedRevenue: "1000.10", stageId: stages[0]!.id });
    await createLead(boss, { name: "B", kind: "opportunity", expectedRevenue: "2000.20", stageId: stages[0]!.id });
    await createLead(boss, { name: "C", kind: "opportunity", expectedRevenue: "500", stageId: stages[1]!.id });
    const board = await pipelineBoard(boss);
    const first = board.find((c) => c.stage.id === stages[0]!.id)!;
    expect(first.count).toBe(2);
    expect(first.revenue).toBe("3000.30");
    expect(first.weighted).toBe("300.03");
    expect(first.leads.map((l) => l.name).sort()).toEqual(["A", "B"]);
    const second = board.find((c) => c.stage.id === stages[1]!.id)!;
    expect(second.revenue).toBe("500.00");
  });
  it("filters and searches", async () => {
    expect((await listLeads(boss, { kind: "opportunity", states: ["open"], q: "burger" })).total).toBe(0); // that one was lost
    expect((await listLeads(boss, { states: ["lost"] })).total).toBe(1);
    expect((await listLeads(boss, { q: "star", states: ["open", "won", "lost"] })).total).toBe(1);
    expect((await listLeads(boss, { mine: true })).rows.every((r) => r.owner_id === boss.userId)).toBe(true);
    const sorted = await listLeads(boss, { kind: "opportunity", states: ["open"], sort: "revenue" });
    expect(Number(sorted.rows[0]!.expected_revenue)).toBeGreaterThanOrEqual(Number(sorted.rows[1]!.expected_revenue));
  });
  it("summarises by stage, owner and state, and gives the headline figures", async () => {
    const byStage = await leadSummary(boss, "stage", { kind: "opportunity", states: ["open"] });
    expect(byStage.find((r) => r.key === "New")).toMatchObject({ count: 2, revenue: "3000.30" });
    const byState = await leadSummary(boss, "state");
    expect(byState.map((r) => r.key).sort()).toEqual(["lost", "open"]);
    const s = await crmStats(boss);
    expect(s.openDeals).toBe(4);
    expect(s.lostThisMonth).toBe(1);
    expect(s.winRate).toBe("0.0");
    await winLead(boss, (await listLeads(boss, { q: "A", kind: "opportunity" })).rows.find((r) => r.name === "A")!.id);
    expect((await crmStats(boss)).winRate).toBe("50.0");
  });
});
