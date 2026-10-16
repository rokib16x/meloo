import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listJournals } from "../modules/accounting/service";
import { depreciationSchedule, registerAsset, runDepreciation } from "../modules/assets/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, nobody: Ctx;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("sched");
  await installModules(t, catalogue, ["assets"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Assets Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  nobody = await newUser(t, "nobody");
  const hq = await withTenant(t, rootOutletId);
  const bank = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
  // 12 000 over 12 months from December 2025: 1 000 a month.
  await registerAsset(boss, { outletId: hq, name: "Compressor", category: "equipment", cost: "12000", acquiredOn: "2025-12-01", lifeMonths: 12, purchaseJournalId: bank });
  await registerAsset(boss, { outletId: hq, name: "Van", category: "vehicle", cost: "6000", acquiredOn: "2026-03-10", lifeMonths: 6, purchaseJournalId: bank });
  await runDepreciation(boss, { through: "2026-12-31" });
});
afterAll(closePools);

describe("depreciation schedule", () => {
  it("shows book value at the start, the year's depreciation and book value at the end", async () => {
    const y25 = await depreciationSchedule(boss, 2025);
    expect(y25.rows.map((r) => [r.name, r.opening, r.depreciation, r.closing])).toEqual([["Compressor", "12000.00", "1000.00", "11000.00"]]); // the van was bought later
    const y26 = await depreciationSchedule(boss, 2026);
    expect(y26.rows.map((r) => [r.name, r.opening, r.depreciation, r.closing])).toEqual([["Compressor", "11000.00", "11000.00", "0.00"], ["Van", "6000.00", "6000.00", "0.00"]]);
    expect(y26.totals).toEqual({ cost: "18000.00", opening: "17000.00", depreciation: "17000.00", closing: "0.00" });
  });

  it("refuses a nonsense year and people who may not read assets", async () => {
    await expect(depreciationSchedule(boss, 12)).rejects.toThrow(/Choose a year/);
    await expect(depreciationSchedule(nobody, 2026)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
