import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listDimensions, listJournals } from "../modules/accounting/service";
import { registerAsset, runDepreciation } from "../modules/assets/service";
import { createVehicle } from "../modules/fleet/service";
import { coldchainReport } from "../modules/pack_coldchain/reports";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, mgr: Ctx, reader: Ctx, hq: string;

beforeAll(async () => {
  await freshDb();
  t = await newTenant("coldchain");
  await installModules(t, catalogue, ["pack_coldchain"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, [id("Owner"), id("Chief Accountant"), id("Cold Chain Manager")]);
  mgr = await newUser(t, "mona");
  await setUserRoles(boss, mgr.userId, [id("Cold Chain Manager")]);
  reader = await newUser(t, "rae");
  await setUserRoles(boss, reader.userId, [id("Accounting Reader")]);
  hq = await withTenant(t, rootOutletId);
});
afterAll(closePools);

describe("cold chain pack", () => {
  it("installs every cold-chain app, the glue, and the three business lines", async () => {
    const dim = (await listDimensions(boss)).find((d) => d.key === "business_line")!;
    expect(dim.values.map((v) => v.code).sort()).toEqual(["CLD", "TRD", "TRN"]);
    const names = (await withTenant(t, (tx) => tx.query("SELECT module FROM module_state ORDER BY module"))).rows.map((r) => r.module);
    expect(names).toEqual(expect.arrayContaining(["coldstorage", "fleet", "assets", "fleet_assets", "landed_cost", "stock_account"]));
  });

  it("the manager role can work across the pack", async () => {
    const j = (await listJournals(mgr)).find((x) => x.code === "BNK")!;
    expect(j).toBeTruthy();
    const v = await createVehicle(mgr, { outletId: hq, regNo: "CC-1", purchaseCost: "120000", purchasedOn: "2026-01-01" });
    const a = (await coldchainReport(mgr, { from: "2026-01-01", to: "2026-12-31" })).assets;
    expect(a.allowed && a.data.some((x) => x.name.includes("CC-1"))).toBe(true);
    expect(v.id).toBeTruthy();
  });

  it("the report shows each part only to people who may read it", async () => {
    await registerAsset(boss, { outletId: hq, name: "Chiller", category: "equipment", cost: "1200", acquiredOn: "2026-01-01", lifeMonths: 12 });
    const r = await coldchainReport(reader, { from: "2026-01-01", to: "2026-12-31" });
    expect(r.lines.allowed).toBe(true);
    expect(r.vans.allowed).toBe(false);
    expect(r.storage.allowed).toBe(false);
    expect(r.assets.allowed).toBe(false);
    const full = await coldchainReport(boss, { from: "2026-01-01", to: "2026-12-31" });
    expect(full.vans.allowed && full.storage.allowed && full.assets.allowed).toBe(true);
  });
});
