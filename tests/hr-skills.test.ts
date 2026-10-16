import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmployee } from "../modules/hr/service";
import { addResumeLine, deleteSkill, employeeSkills, listResume, listSkills, peopleWithSkill, removeResumeLine, saveSkill, setEmployeeSkill } from "../modules/hr/skills";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, lead: Ctx, staff: Ctx, ann: string, bob: string;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("skills");
  await installModules(t, catalogue, ["hr"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "HR Officer"].map(id));
  lead = await newUser(t, "lena");
  staff = await newUser(t, "stan");
  await setUserRoles(boss, lead.userId, [id("Team Lead")]);
  await setUserRoles(boss, staff.userId, [id("Employee")]);
  ann = (await createEmployee(boss, { name: "Ann Rahman" })).id;
  bob = (await createEmployee(boss, { name: "Bob Karim" })).id;
});
afterAll(closePools);

describe("skills", () => {
  it("are a list HR keeps, visible to every employee", async () => {
    await saveSkill(boss, { name: "Baking" });
    await saveSkill(boss, { name: "Forklift licence" });
    expect((await listSkills(staff)).map((s) => s.name)).toContain("Baking");
    await expect(saveSkill(staff, { name: "Sneaky" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveSkill(boss, { name: "Baking" })).rejects.toThrow("already a skill");
    await expect(saveSkill(boss, { name: "baking" })).rejects.toThrow("already a skill");
    await expect(saveSkill(boss, { name: " " })).rejects.toBeInstanceOf(UserError);
  });

  it("are given to people at a level, changed, and taken away with level 0", async () => {
    const baking = (await listSkills(boss)).find((s) => s.name === "Baking")!.id;
    await setEmployeeSkill(boss, ann, baking, 4);
    await setEmployeeSkill(boss, bob, baking, 2);
    await setEmployeeSkill(boss, ann, baking, 5);
    expect((await employeeSkills(staff, ann)).map((s) => [s.name, s.level])).toEqual([["Baking", 5]]);
    expect((await peopleWithSkill(staff, baking)).map((p) => [p.name, p.level])).toEqual([["Ann Rahman", 5], ["Bob Karim", 2]]);
    await expect(setEmployeeSkill(staff, ann, baking, 3)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setEmployeeSkill(boss, ann, baking, 6)).rejects.toBeInstanceOf(UserError);
    await setEmployeeSkill(boss, bob, baking, 0);
    expect((await peopleWithSkill(boss, baking)).map((p) => p.name)).toEqual(["Ann Rahman"]);
  });

  it("cannot be deleted while someone has them, and a switched-off one cannot be given", async () => {
    const baking = (await listSkills(boss)).find((s) => s.name === "Baking")!;
    expect(baking.people).toBe(1);
    await expect(deleteSkill(boss, baking.id)).rejects.toThrow("Someone has this skill");
    const licence = (await listSkills(boss)).find((s) => s.name === "Forklift licence")!;
    await saveSkill(boss, { id: licence.id, name: "Forklift licence", isActive: false });
    await expect(setEmployeeSkill(boss, ann, licence.id, 3)).rejects.toThrow("isn't available");
    await deleteSkill(boss, licence.id);
    expect((await listSkills(boss, true)).map((s) => s.name)).not.toContain("Forklift licence");
  });
});

describe("resume", () => {
  it("holds experience, education and certificates, read by team leads and kept by HR", async () => {
    await addResumeLine(boss, ann, { kind: "experience", title: "Head baker", organisation: "Old Mill", dateFrom: "2018-01-01", dateTo: "2022-06-30", description: "Ran the night shift" });
    await addResumeLine(boss, ann, { kind: "education", title: "Diploma in Food Technology", organisation: "Dhaka Polytechnic", dateFrom: "2014-01-01", dateTo: "2017-12-31" });
    await addResumeLine(boss, ann, { kind: "certificate", title: "Food safety level 2" });
    const lines = await listResume(lead, ann);
    expect(lines.map((l) => [l.kind, l.title])).toEqual([["certificate", "Food safety level 2"], ["education", "Diploma in Food Technology"], ["experience", "Head baker"]]);
    await expect(listResume(staff, ann)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addResumeLine(lead, ann, { kind: "experience", title: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addResumeLine(boss, ann, { kind: "experience", title: "Backwards", dateFrom: "2020-01-01", dateTo: "2019-01-01" })).rejects.toThrow("before the start");
    await expect(addResumeLine(boss, ann, { kind: "hobby" as "experience", title: "x" })).rejects.toBeInstanceOf(UserError);
    await removeResumeLine(boss, lines[0]!.id);
    expect(await listResume(boss, ann)).toHaveLength(2);
  });
});
