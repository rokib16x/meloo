import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmployee } from "../modules/hr/service";
import { deletePlanStep, launchPlan, listPlans, savePlan, savePlanStep } from "../modules/hr/plans";
import { openActivities } from "../src/platform/records/chatter";
import { catalogue as modules } from "../modules/index";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { UserError } from "../src/platform/errors";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let hr: Ctx, lead: Ctx, ann: Ctx;
let leadEmp: string, annEmp: string, loneEmp: string;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("hrplans");
  await installModules(t, catalogue, ["hr"]);
  hr = await newUser(t, "hana", "Owner");
  const roles = await listRoles(hr);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(hr, hr.userId, ["Owner", "HR Officer"].map(id));
  lead = await newUser(t, "lena");
  ann = await newUser(t, "ann");
  await setUserRoles(hr, lead.userId, [id("Team Lead")]);
  await setUserRoles(hr, ann.userId, [id("Employee")]);
  leadEmp = (await createEmployee(hr, { name: "Lena Lead", userId: lead.userId })).id;
  annEmp = (await createEmployee(hr, { name: "Ann Rahman", userId: ann.userId, managerId: leadEmp })).id;
  loneEmp = (await createEmployee(hr, { name: "No Login" })).id;
});
afterAll(closePools);

describe("onboarding and offboarding plans", () => {
  it("starts every company with an onboarding and an offboarding plan", async () => {
    const plans = await listPlans(hr);
    expect(plans.map((p) => [p.name, p.kind])).toEqual([["Offboarding", "offboarding"], ["Onboarding", "onboarding"]]);
    expect(plans.find((p) => p.name === "Onboarding")!.steps.length).toBe(4);
  });

  it("plans each step for the employee, their manager or the launcher", async () => {
    const onboarding = (await listPlans(hr)).find((p) => p.name === "Onboarding")!;
    const r = await launchPlan(hr, onboarding.id, annEmp);
    expect(r).toEqual({ activities: 4, reassigned: 0 });
    const acts = await openActivities(hr, modules, "hr.employee", annEmp);
    const byWho = (u: string) => acts.filter((a) => a.assignee_id === u).map((a) => a.summary).sort();
    expect(byWho(ann.userId)).toEqual(["Send ID, bank details and signed contract"]);
    expect(byWho(lead.userId)).toEqual(["Check in after the first two weeks", "Plan the first day and introductions"]);
    expect(byWho(hr.userId)).toEqual(["Set up the workstation, accounts and email"]);
  });

  it("gives a step to the launcher, saying so, when the person has no login", async () => {
    const onboarding = (await listPlans(hr)).find((p) => p.name === "Onboarding")!;
    const r = await launchPlan(hr, onboarding.id, loneEmp);
    expect(r).toEqual({ activities: 4, reassigned: 3 });
    const acts = await openActivities(hr, modules, "hr.employee", loneEmp);
    expect(acts.every((a) => a.assignee_id === hr.userId)).toBe(true);
    expect(acts.some((a) => a.summary.includes("for the employee, who has no login"))).toBe(true);
  });

  it("refuses a plan with no steps, and plans nothing", async () => {
    const id = await savePlan(hr, { name: "Empty", kind: "other" });
    await expect(launchPlan(hr, id, annEmp)).rejects.toBeInstanceOf(UserError);
    await savePlanStep(hr, { planId: id, summary: "Only step", responsible: "user" }).catch((e) => expect(e).toBeInstanceOf(UserError));
    await savePlanStep(hr, { planId: id, summary: "Only step", responsible: "user", userId: lead.userId, dueDays: 5 });
    const step = (await listPlans(hr)).find((p) => p.id === id)!.steps[0]!;
    expect(step.user_name).toBeTruthy();
    await deletePlanStep(hr, step.id);
  });

  it("is kept and launched by HR only", async () => {
    const onboarding = (await listPlans(hr)).find((p) => p.name === "Onboarding")!;
    await expect(launchPlan(ann, onboarding.id, annEmp)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(launchPlan(lead, onboarding.id, annEmp)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(savePlan(lead, { name: "Mine" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
