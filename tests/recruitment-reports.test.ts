import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applicationReport } from "../modules/recruitment/reports";
import { createApplicant, createOpening, hireApplicant, refuseApplicant } from "../modules/recruitment/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, nobody: Ctx, cook: string, waiter: string;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("recrep");
  await installModules(t, catalogue, ["recruitment"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Recruitment Manager", "HR Officer"].map((n) => roles.find((r) => r.name === n)!.id));
  nobody = await newUser(t, "nobody");
  cook = (await createOpening(boss, { name: "Line cook", positions: 2 })).id;
  waiter = (await createOpening(boss, { name: "Waiter", positions: 1 })).id;
});
afterAll(closePools);

describe("recruitment reports", () => {
  it("add up applicants by opening, stage, source and refusal reason with hire rate", async () => {
    const a = await createApplicant(boss, { openingId: cook, name: "Nadia", source: "referral" });
    const b = await createApplicant(boss, { openingId: cook, name: "Omar", source: "website" });
    await createApplicant(boss, { openingId: cook, name: "Pia", source: "referral" });
    const d = await createApplicant(boss, { openingId: waiter, name: "Raju" });
    await hireApplicant(boss, a.id);
    await refuseApplicant(boss, b.id, "No experience");
    await refuseApplicant(boss, d.id, "No experience");

    const byOpening = await applicationReport(boss, { by: "opening" });
    expect(byOpening[0]).toMatchObject({ label: "Line cook", applicants: 3, active: 1, hired: 1, refused: 1, hire_rate: "50" });
    expect(byOpening[1]).toMatchObject({ label: "Waiter", applicants: 1, hired: 0, refused: 1, hire_rate: "0" });
    expect(byOpening[0]!.avg_days_to_hire).toBe("0.0");

    const bySource = await applicationReport(boss, { by: "source", days: 30 });
    expect(Object.fromEntries(bySource.map((r) => [r.label, r.applicants]))).toEqual({ referral: 2, website: 1, "-": 1 });
    expect(await applicationReport(boss, { by: "refusal" })).toEqual([expect.objectContaining({ label: "No experience", applicants: 2, refused: 2 })]);
    expect((await applicationReport(boss, { by: "month" }))[0]!.applicants).toBe(4);
    expect((await applicationReport(boss, { by: "stage" })).reduce((n, r) => n + r.applicants, 0)).toBe(4);
  });
  it("refuses people without access", async () => {
    await expect(applicationReport(nobody, { by: "opening" })).rejects.toThrow();
  });
});
