import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getEmployee, listEmployees, saveDepartment, saveJob } from "../modules/hr/service";
import { createApplicant, createOpening, deleteApplicant, deleteOpening, deleteStage, getApplicant, hireApplicant, listApplicants, listOpenings, listStages, moveApplicant, recruitmentStats, refuseApplicant, reopenApplicant, saveStage, setOpeningState, updateApplicant } from "../modules/recruitment/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, rec: Ctx, reader: Ctx, opening: string, deptId: string, jobId: string;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("rec");
  await installModules(t, catalogue, ["recruitment"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Recruitment Manager"].map(id));
  rec = await newUser(t, "ria");
  reader = await newUser(t, "rita");
  await setUserRoles(boss, rec.userId, [id("Recruiter")]);
  await setUserRoles(boss, reader.userId, [id("Recruitment Reader")]);
  deptId = (await saveDepartment(boss, { name: "Kitchen" })).id;
  jobId = (await saveJob(boss, { name: "Cook", departmentId: deptId })).id;
  opening = (await createOpening(boss, { name: "Line cook", jobId, departmentId: deptId, positions: 1, recruiterId: rec.userId })).id;
});
afterAll(closePools);

describe("recruitment", () => {
  it("starts with a pipeline of stages, one of them the hired stage", async () => {
    const s = await listStages(boss);
    expect(s.map((x) => x.name)).toEqual(["New", "Qualified", "Interview", "Offer", "Hired"]);
    expect(s.filter((x) => x.is_hired)).toHaveLength(1);
  });

  it("takes an applicant into the first stage, moves them, and will not move them into the hired stage by hand", async () => {
    const a = await createApplicant(rec, { openingId: opening, name: "Nadia Karim", email: "nadia@example.test", phone: "+8801711000099", expectedSalary: "30000" });
    expect(a).toMatchObject({ state: "active", number: expect.stringMatching(/^APP-/) });
    const stages = await listStages(rec);
    const moved = await moveApplicant(rec, a.id, stages.find((s) => s.name === "Interview")!.id);
    expect(moved.stage_id).toBe(stages.find((s) => s.name === "Interview")!.id);
    await expect(moveApplicant(rec, a.id, stages.find((s) => s.is_hired)!.id)).rejects.toThrow(/Hire button/);
    await updateApplicant(rec, a.id, { priority: 3, notes: "Strong" });
    expect((await getApplicant(rec, a.id)).priority).toBe(3);
  });

  it("refusal needs a reason and can be undone", async () => {
    const a = await createApplicant(rec, { openingId: opening, name: "Late Applicant" });
    await expect(refuseApplicant(rec, a.id, "  ")).rejects.toBeInstanceOf(UserError);
    expect(await refuseApplicant(rec, a.id, "Not enough experience")).toMatchObject({ state: "refused", refuse_reason: "Not enough experience" });
    await expect(moveApplicant(rec, a.id, (await listStages(rec))[1]!.id)).rejects.toBeInstanceOf(UserError);
    expect(await reopenApplicant(rec, a.id)).toMatchObject({ state: "active", refuse_reason: null });
    await deleteApplicant(boss, a.id);
  });

  it("hiring creates the employee with the opening's job and department, and closes a filled opening", async () => {
    const a = (await listApplicants(boss, { q: "Nadia" })).rows[0]!;
    await expect(hireApplicant(rec, a.id)).rejects.toBeInstanceOf(ForbiddenError);
    const { applicant, employeeId } = await hireApplicant(boss, a.id, { hireDate: "2026-05-01" });
    expect(applicant).toMatchObject({ state: "hired", employee_id: employeeId });
    const e = await getEmployee(boss, employeeId);
    expect(e).toMatchObject({ name: "Nadia Karim", job_name: "Cook", department_name: "Kitchen", work_email: "nadia@example.test", work_phone: "+8801711000099" });
    expect((await listApplicants(boss, { id: a.id })).rows[0]!.stage_name).toBe("Hired");
    expect((await listOpenings(boss, { id: opening }))[0]).toMatchObject({ state: "closed", hired: 1 });
    await expect(hireApplicant(boss, a.id)).rejects.toThrow(/already hired/);
    await expect(deleteApplicant(boss, a.id)).rejects.toThrow(/hired/);
    await expect(createApplicant(rec, { openingId: opening, name: "Too Late" })).rejects.toThrow(/closed/);
    expect((await listEmployees(boss, { q: "Nadia" })).total).toBe(1);
  });

  it("reports how hiring stands", async () => {
    await setOpeningState(boss, opening, "open");
    const o2 = (await createOpening(boss, { name: "Waiter", positions: 3 })).id;
    await createApplicant(rec, { openingId: o2, name: "Someone" });
    const s = await recruitmentStats(boss);
    expect(s).toMatchObject({ openOpenings: 2, active: 1, hiredLast30: 1, unfilled: 3 });
    expect(s.avgDaysToHire).not.toBeNull();
  });

  it("lets only managers change openings and stages, and readers only look", async () => {
    await expect(createOpening(rec, { name: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveStage(rec, { name: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    const colored = await saveStage(boss, { name: "Colourful", color: "ok" });
    expect(colored.color).toBe("ok");
    expect((await listStages(boss)).find((x) => x.id === colored.id)?.color).toBe("ok");
    await expect(saveStage(boss, { id: colored.id, name: "Colourful", color: "pink" })).rejects.toThrow();
    expect((await saveStage(boss, { id: colored.id, name: "Colourful", color: "" })).color).toBeNull();
    await deleteStage(boss, colored.id);
    await expect(createApplicant(reader, { openingId: opening, name: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listApplicants(reader)).total).toBeGreaterThan(0);
    await expect(deleteOpening(boss, opening)).rejects.toThrow(/applicants/);
  });
});

describe("recruitment over the API", () => {
  it("creates an applicant and hires them", async () => {
    const { handle } = await import("../src/platform/api/http");
    const { createApiToken } = await import("../src/platform/api/tokens");
    const W = await createApiToken(boss, "w", "write");
    const call = async (method: string, path: string, body?: unknown) => {
      const [p] = path.split("?");
      const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
      return { status: res.status, json: await res.json() };
    };
    const o = await call("POST", "openings", { name: "Cashier", positions: 1 });
    expect(o.status).toBe(201);
    const a = await call("POST", "applicants", { openingId: o.json.data.id, name: "Via API", email: "api@example.test" });
    expect(a.status).toBe(201);
    const hired = await call("POST", `applicants/${a.json.data.id}/hire`, {});
    expect(hired.status).toBe(200);
    const got = await call("GET", `applicants/${a.json.data.id}`);
    expect(got.json.data).toMatchObject({ state: "hired", stageName: "Hired" });
    expect(got.json.data.employeeId).toBeTruthy();
  });
});
