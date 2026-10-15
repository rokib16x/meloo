import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listJournals, setLockDate, trialBalance } from "../modules/accounting/service";
import { bookAssetPurchase, disposeAsset, getAsset, listAssets, registerAsset, runDepreciation } from "../modules/assets/service";
import { createVehicle, vanProfit } from "../modules/fleet/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, clerk: Ctx;
let hq: string, bankJ: string;
const bal = async (code: string) => (await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? "0.00";

beforeAll(async () => {
  await freshDb();
  t = await newTenant("assets");
  await installModules(t, catalogue, ["fleet", "assets"]); // fleet_assets glue installs itself
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Fleet Manager", "Assets Manager"].map(id));
  clerk = await newUser(t, "cleo");
  await setUserRoles(boss, clerk.userId, [id("Assets Clerk")]);
  hq = await withTenant(t, rootOutletId);
  bankJ = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
});
afterAll(closePools);

describe("register and depreciate", () => {
  let id: string;
  it("books the purchase and depreciation month by month, to the cent", async () => {
    const a = await registerAsset(boss, { outletId: hq, name: "Generator", category: "equipment", cost: "10000", salvage: "1000", acquiredOn: "2025-01-15", lifeMonths: 7, purchaseJournalId: bankJ });
    id = a.id;
    expect(a.purchase_booked).toBe(true);
    expect(await bal("1510")).toBe("10000.00");
    const r = await runDepreciation(boss, { through: "2025-03-31" });
    expect(r).toEqual({ entries: 3, total: "3857.13" }); // 9000 / 7 = 1285.71 a month
    expect(await bal("1590")).toBe("-3857.13");
    expect((await getAsset(boss, id)).book_value).toBe("6142.87");
  });

  it("is safe to run twice, and the final month absorbs the rounding", async () => {
    expect(await runDepreciation(boss, { through: "2025-03-31" })).toEqual({ entries: 0, total: "0.00" });
    const r = await runDepreciation(boss, { through: "2030-12-31" });
    expect(r.entries).toBe(4);
    const a = await getAsset(boss, id);
    expect(a.accumulated).toBe("9000.00");
    expect(a.book_value).toBe("1000.00");
    expect(a.schedule.at(-1)).toMatchObject({ period: "2025-07", amount: "1285.74" });
  });

  it("clerks may register but not depreciate, dispose or book purchases", async () => {
    const a = await registerAsset(clerk, { outletId: hq, name: "Shelf", cost: "600", acquiredOn: "2025-02-01", lifeMonths: 6 });
    expect(a.purchase_booked).toBe(false);
    await expect(runDepreciation(clerk, { through: "2025-06-30" })).resolves.toEqual({ entries: 0, total: "0.00" });
    await expect(disposeAsset(clerk, a.id, { date: "2025-03-01" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(bookAssetPurchase(clerk, a.id, { journalId: bankJ })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(registerAsset(clerk, { outletId: hq, name: "X", cost: "10", acquiredOn: "2025-02-01", lifeMonths: 6, purchaseJournalId: bankJ })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("validates the inputs", async () => {
    await expect(registerAsset(boss, { outletId: hq, name: "Bad", cost: "100", salvage: "100", acquiredOn: "2025-02-01", lifeMonths: 6 })).rejects.toThrow("salvage");
    await expect(registerAsset(boss, { outletId: hq, name: "Bad", cost: "0", acquiredOn: "2025-02-01", lifeMonths: 6 })).rejects.toThrow();
  });
});

describe("disposal", () => {
  it("removes cost and depreciation and books the gain", async () => {
    const a = await registerAsset(boss, { outletId: hq, name: "Old press", category: "equipment", cost: "1200", acquiredOn: "2026-01-01", lifeMonths: 12, purchaseJournalId: bankJ });
    await runDepreciation(boss, { through: "2026-03-31" }); // 300 booked
    const before = await bal("1510");
    const d = await disposeAsset(boss, a.id, { date: "2026-04-01", proceeds: "1000", journalId: bankJ });
    expect(d.status).toBe("disposed");
    expect(Number(before) - Number(await bal("1510"))).toBe(1200);
    expect(await bal("4900")).toBe("-100.00"); // proceeds 1000 vs book value 900
    await expect(disposeAsset(boss, a.id, { date: "2026-04-02" })).rejects.toThrow("already");
    // disposed assets no longer depreciate
    await runDepreciation(boss, { through: "2026-12-31" });
    expect((await getAsset(boss, a.id)).accumulated).toBe("300.00");
  });

  it("books a loss when it sells below book value", async () => {
    const a = await registerAsset(boss, { outletId: hq, name: "Scrap me", category: "equipment", cost: "500", acquiredOn: "2026-01-01", lifeMonths: 10, purchaseJournalId: bankJ });
    await disposeAsset(boss, a.id, { date: "2026-01-20" });
    expect(await bal("5900")).toBe("500.00");
  });

  it("needs the purchase booked first", async () => {
    const a = await registerAsset(boss, { outletId: hq, name: "Unbooked", cost: "100", acquiredOn: "2026-01-01", lifeMonths: 10 });
    await expect(disposeAsset(boss, a.id, { date: "2026-02-01" })).rejects.toThrow("Book the purchase");
    await bookAssetPurchase(boss, a.id, { journalId: bankJ });
    await expect(bookAssetPurchase(boss, a.id, { journalId: bankJ })).rejects.toThrow("already");
  });
});

describe("vans", () => {
  it("a van with a purchase price becomes an asset whose depreciation lands in the van's profit", async () => {
    const v = await createVehicle(boss, { outletId: hq, regNo: "VAN-1", capacityKg: "1000", purchaseCost: "600000", purchasedOn: "2027-01-05" });
    const a = (await listAssets(boss)).find((x) => x.name.includes("VAN-1"))!;
    expect(a).toMatchObject({ category: "vehicle", cost: "600000.00", life_months: 60, purchase_booked: false });
    await bookAssetPurchase(boss, a.id, { journalId: bankJ });
    await runDepreciation(boss, { through: "2027-02-28" });
    const p = (await vanProfit(boss, { from: "2027-01-01", to: "2027-12-31" })).find((x) => x.vehicle_id === v.id)!;
    expect(p.expense).toBe("20000.00"); // 2 months x 10,000
    expect(p.profit).toBe("-20000.00");
  });
});

describe("period lock", () => {
  it("refuses with a clear message when the month is locked", async () => {
    await registerAsset(boss, { outletId: hq, name: "Late", category: "equipment", cost: "1200", acquiredOn: "2028-01-01", lifeMonths: 12, purchaseJournalId: bankJ });
    await setLockDate(boss, "2028-01-31");
    await expect(runDepreciation(boss, { through: "2028-01-31" })).rejects.toThrow(/books are closed/);
  });
});
