import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveDepartment } from "../modules/hr/service";
import {
  createApplicant, createOpening, deleteRefuseReason, getApplicant, listApplicants, listOpenings, listRefuseReasons, listStages, moveApplicant, refuseApplicant, reopenApplicant,
  saveRefuseReason, setKanbanState, toggleFavorite, updateApplicant, updateOpening,
} from "../modules/recruitment/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, rec: Ctx, reader: Ctx, cook: string, waiter: string;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("recboard");
  await installModules(t, catalogue, ["recruitment"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Recruitment Manager"].map(id));
  rec = await newUser(t, "ria");
  reader = await newUser(t, "rita");
  await setUserRoles(boss, rec.userId, [id("Recruiter")]);
  await setUserRoles(boss, reader.userId, [id("Recruitment Reader")]);
  const kitchen = (await saveDepartment(boss, { name: "Kitchen" })).id;
  cook = (await createOpening(boss, { name: "Line cook", departmentId: kitchen, positions: 3, recruiterId: rec.userId, tags: "Urgent, Night shift, Urgent", salaryMin: "20000", salaryMax: "30000", isPublished: true })).id;
  waiter = (await createOpening(boss, { name: "Waiter", positions: 1 })).id;
});
afterAll(closePools);

describe("job positions board", () => {
  it("keeps tags clean and refuses an upside-down salary range", async () => {
    const o = (await listOpenings(boss, { id: cook }))[0]!;
    expect(o).toMatchObject({ tags: ["Urgent", "Night shift"], salary_min: "20000.00", salary_max: "30000.00", is_published: true });
    await expect(updateOpening(boss, cook, { salaryMin: "40000" })).rejects.toThrow("highest salary");
    await expect(createOpening(boss, { name: "Odd", salaryMin: "5", salaryMax: "1" })).rejects.toThrow("highest salary");
  });

  it("counts new, in progress and still to recruit", async () => {
    const a = await createApplicant(rec, { openingId: cook, name: "Nadia" });
    await createApplicant(rec, { openingId: cook, name: "Omar" });
    const stages = await listStages(boss);
    await moveApplicant(rec, a.id, stages[1]!.id);
    const o = (await listOpenings(rec, { id: cook }))[0]!;
    expect([o.new_count, o.active, o.to_recruit]).toEqual([1, 2, 3]);
    // The applicant follows the position's recruiter unless one is named.
    expect(a.recruiter_id).toBe(rec.userId);
  });

  it("stars favourites per person and lists them first", async () => {
    expect(await toggleFavorite(rec, waiter)).toBe(true);
    expect((await listOpenings(rec)).map((o) => o.name)).toEqual(["Waiter", "Line cook"]);
    expect((await listOpenings(boss)).map((o) => o.name)).toEqual(["Line cook", "Waiter"]);
    expect((await listOpenings(rec, { favorites: true })).map((o) => o.name)).toEqual(["Waiter"]);
    expect(await toggleFavorite(rec, waiter)).toBe(false);
    expect((await listOpenings(rec, { mine: true })).map((o) => o.name)).toEqual(["Line cook"]);
    expect((await listOpenings(rec, { published: true })).map((o) => o.name)).toEqual(["Line cook"]);
    expect((await listOpenings(rec, { names: ["wait"] })).map((o) => o.name)).toEqual(["Waiter"]);
  });
});

describe("applications", () => {
  it("has a state dot that a new stage clears, and counts days in the stage", async () => {
    const a = await createApplicant(rec, { openingId: cook, name: "Priya", tags: "Referral", availability: "2020-01-01", linkedin: "https://example.com/priya" });
    expect((await setKanbanState(rec, a.id, "done")).kanban_state).toBe("done");
    expect((await listApplicants(rec, { kanbanStates: ["done"] })).rows.map((r) => r.name)).toEqual(["Priya"]);
    const moved = await moveApplicant(rec, a.id, (await listStages(boss))[2]!.id);
    expect(moved.kanban_state).toBe("normal");
    expect((await getApplicant(rec, a.id)).days_in_stage).toBe(0);
    await expect(setKanbanState(reader, a.id, "blocked")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("filters by recruiter, tag, availability and field search", async () => {
    const free = await createApplicant(boss, { openingId: waiter, name: "Zed", availability: "2999-01-01" });
    expect((await listApplicants(boss, { unassigned: true })).rows.map((r) => r.name)).toEqual(["Zed"]);
    expect((await listApplicants(rec, { mine: true })).rows.every((r) => r.recruiter_id === rec.userId)).toBe(true);
    expect((await listApplicants(boss, { tags: ["refer"] })).rows.map((r) => r.name)).toEqual(["Priya"]);
    expect((await listApplicants(boss, { available: true })).rows.map((r) => r.id)).not.toContain(free.id);
    expect((await listApplicants(boss, { jobs: ["waiter"] })).rows.map((r) => r.name)).toEqual(["Zed"]);
    expect((await updateApplicant(boss, free.id, { recruiterId: rec.userId, proposedSalary: "25000", degree: "Diploma" }))).toMatchObject({ recruiter_id: rec.userId, proposed_salary: "25000.00", degree: "Diploma" });
  });

  it("refuses with a reason from the list, a note, or both", async () => {
    const reasons = await listRefuseReasons(boss);
    expect(reasons.map((r) => r.name)).toContain("Job already filled");
    const filled = reasons.find((r) => r.name === "Job already filled")!;
    const a = await createApplicant(rec, { openingId: cook, name: "Quinn" });
    await expect(refuseApplicant(rec, a.id, "  ")).rejects.toThrow("Say why");
    const r = await refuseApplicant(rec, a.id, "met someone better", { reasonId: filled.id });
    expect(r).toMatchObject({ state: "refused", refuse_reason: "Job already filled: met someone better", refuse_reason_id: filled.id });
    expect((await listApplicants(boss, { refuseReasonIds: [filled.id] })).rows.map((x) => x.refuse_reason_name)).toEqual(["Job already filled"]);
    expect((await reopenApplicant(rec, a.id)).refuse_reason_id).toBeNull();
    // A used reason can't be deleted, only switched off; managers only.
    await refuseApplicant(rec, a.id, "", { reasonId: filled.id });
    await expect(deleteRefuseReason(boss, filled.id)).rejects.toThrow("Switch it off");
    await expect(saveRefuseReason(rec, { name: "Too far" })).rejects.toBeInstanceOf(ForbiddenError);
    const off = await saveRefuseReason(boss, { id: filled.id, name: filled.name, isActive: false });
    expect(off.is_active).toBe(false);
    const b = await createApplicant(rec, { openingId: cook, name: "Ravi" });
    await expect(refuseApplicant(rec, b.id, "", { reasonId: filled.id })).rejects.toThrow("isn't available");
  });
});
