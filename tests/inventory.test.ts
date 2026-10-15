import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import {
  adjustStock, createLocation, issueStock, listLocations, listMoves, receiveStock, renameLocation, reverseMove,
  stockReport, stockValuation, transferStock, type Location,
} from "../modules/inventory/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { disableModule, installModules, planUninstall, uninstallModule } from "../src/platform/modules/installer";
import { createOutlet, rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withAdmin, withTenant } from "./helpers";

let t: string;
let boss: Ctx, mgr: Ctx, keeper: Ctx, reader: Ctx, keeperA: Ctx;
let hq: string, outletA: string, outletB: string;
let main: Location, storeA: Location, storeB: Location, kfcRoom: Location;
let fries: string, nuts: string, wings: string, service: string, kfc: string;

const D = "2099-01-01"; // far-future expiries so tests don't depend on today's date
const soon = (days: number) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);
const qtyAt = async (productId: string, loc: Location) =>
  (await stockReport(boss, { productId, locationId: loc.id })).reduce((n, r) => n + Number(r.qty), 0);
const moveCount = async () => withTenant(t, async (tx) => (await tx.query("SELECT count(*)::int AS n FROM stock_move")).rows[0].n as number);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("inv");
  await installModules(t, catalogue, ["inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, [id("Owner"), id("Products Manager"), id("Contacts Manager"), id("Inventory Manager")]);

  hq = await withTenant(t, rootOutletId);
  outletA = await createOutlet(boss, { parentId: hq, kind: "outlet", name: "Outlet A" });
  outletB = await createOutlet(boss, { parentId: hq, kind: "outlet", name: "Outlet B" });
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!;
  storeA = await createLocation(boss, { outletId: outletA, name: "Store A" });
  storeB = await createLocation(boss, { outletId: outletB, name: "Store B" });
  kfc = (await createParty(boss, { name: "KFC", isCustomer: true })).id;
  kfcRoom = await createLocation(boss, { outletId: hq, name: "KFC room", ownerPartyId: kfc });

  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  fries = (await createProduct(boss, { sku: "FRY", name: "Fries", uomId: u.kg!, cost: "100", tracking: "lot_expiry" })).id;
  wings = (await createProduct(boss, { sku: "WNG", name: "Wings", uomId: u.kg!, cost: "50", tracking: "lot" })).id;
  nuts = (await createProduct(boss, { sku: "NUT", name: "Nuts", uomId: u.pcs!, cost: "10" })).id;
  service = (await createProduct(boss, { sku: "SVC", name: "Delivery", uomId: u.pcs!, kind: "service" })).id;

  mgr = await newUser(t, "mona");
  keeper = await newUser(t, "kim");
  reader = await newUser(t, "rae");
  keeperA = await newUser(t, "kai");
  await setUserRoles(boss, mgr.userId, [id("Inventory Manager")]);
  await setUserRoles(boss, keeper.userId, [id("Storekeeper")]);
  await setUserRoles(boss, reader.userId, [id("Inventory Reader")]);
  await setUserRoles(boss, keeperA.userId, [{ roleId: id("Storekeeper"), scopeId: outletA }]);
});
afterAll(closePools);

describe("receiving", () => {
  it("batch-tracked products need a batch number and (if they expire) an expiry date", async () => {
    await expect(receiveStock(keeper, { productId: fries, toLocationId: main.id, qty: "10" })).rejects.toThrow("batch number");
    await expect(receiveStock(keeper, { productId: fries, toLocationId: main.id, qty: "10", lotCode: "F1" })).rejects.toThrow("expiry date");
    await expect(receiveStock(keeper, { productId: nuts, toLocationId: main.id, qty: "10", lotCode: "X" })).rejects.toThrow("isn't tracked");
    await expect(receiveStock(keeper, { productId: service, toLocationId: main.id, qty: "1" })).rejects.toThrow("Services");
    expect(await moveCount()).toBe(0);
  });

  it("validates quantities and costs", async () => {
    for (const bad of ["0", "-1", "abc", "1.1234567", ""]) {
      await expect(receiveStock(keeper, { productId: nuts, toLocationId: main.id, qty: bad })).rejects.toBeInstanceOf(UserError);
    }
    await expect(receiveStock(keeper, { productId: nuts, toLocationId: main.id, qty: "1", unitCost: "-5" })).rejects.toBeInstanceOf(UserError);
  });

  it("records the movement, the batch and the balance", async () => {
    const m = await receiveStock(keeper, { productId: fries, toLocationId: main.id, qty: "10", lotCode: "F1", expiryDate: D, unitCost: "100" });
    expect(m).toMatchObject({ qty: "10.000000", unit_cost: "100.000000" });
    const row = (await stockReport(mgr, { productId: fries }))[0]!;
    expect(row).toMatchObject({ lot_code: "F1", expiry_date: D, qty: "10.000000", location_name: "Main stock", unit_cost: "100.000000", value: "1000.0000" });
  });

  it("the batch cost becomes the weighted average when more arrives", async () => {
    await receiveStock(keeper, { productId: fries, toLocationId: main.id, qty: "10", lotCode: "F1", expiryDate: D, unitCost: "130" });
    const row = (await stockReport(mgr, { productId: fries }))[0]!;
    expect(row).toMatchObject({ qty: "20.000000", unit_cost: "115.000000", value: "2300.0000" });
  });

  it("refuses a different expiry for an existing batch", async () => {
    await expect(receiveStock(keeper, { productId: fries, toLocationId: main.id, qty: "1", lotCode: "F1", expiryDate: "2099-02-02" })).rejects.toThrow("already exists with expiry");
  });

  it("decimal quantities are exact", async () => {
    await receiveStock(keeper, { productId: wings, toLocationId: main.id, qty: "0.1", lotCode: "W1" });
    await receiveStock(keeper, { productId: wings, toLocationId: main.id, qty: "0.2", lotCode: "W1" });
    expect((await stockReport(keeper, { productId: wings }))[0]!.qty).toBe("0.300000");
    await issueStock(keeper, { productId: wings, fromLocationId: main.id, qty: "0.3" });
    expect(await stockReport(keeper, { productId: wings })).toEqual([]);
  });
});

describe("issuing: FEFO, FIFO, expiry and shortages", () => {
  const lot = (productId: string, code: string, expiry: string | null, received: string) =>
    withAdmin((tx) => tx.query("UPDATE lot SET received_on = $4 WHERE product_id = $1 AND code = $2 AND $3::text IS NOT DISTINCT FROM $3::text", [productId, code, expiry, received]));

  beforeAll(async () => {
    // Existing F1 (20 kg, expires 2099). Add an earlier-expiring batch received later, and a batch with no expiry.
    await receiveStock(keeper, { productId: fries, toLocationId: main.id, qty: "10", lotCode: "F2", expiryDate: "2098-06-01", unitCost: "90" });
    await lot(fries, "F1", D, "2026-01-01");
    await lot(fries, "F2", "2098-06-01", "2026-03-01");
  });

  it("FEFO takes the earliest expiry first, across batches, and records each batch's cost", async () => {
    const moves = await issueStock(keeper, { productId: fries, fromLocationId: main.id, qty: "12" });
    expect(moves.map((m) => [m.qty, m.unit_cost])).toEqual([["10.000000", "90.000000"], ["2.000000", "115.000000"]]);
    const left = await stockReport(mgr, { productId: fries });
    expect(left.map((r) => [r.lot_code, r.qty])).toEqual([["F1", "18.000000"]]);
  });

  it("FIFO takes the earliest received first", async () => {
    await receiveStock(keeper, { productId: fries, toLocationId: main.id, qty: "5", lotCode: "F3", expiryDate: "2097-01-01", unitCost: "80" });
    await lot(fries, "F3", "2097-01-01", "2026-06-01");
    const moves = await issueStock(keeper, { productId: fries, fromLocationId: main.id, qty: "1", strategy: "fifo" });
    expect(moves).toHaveLength(1);
    expect((await withTenant(t, async (tx) => (await tx.query("SELECT code FROM lot WHERE id = $1", [moves[0]!.lot_id])).rows[0].code))).toBe("F1");
    const fefo = await issueStock(keeper, { productId: fries, fromLocationId: main.id, qty: "1" });
    expect((await withTenant(t, async (tx) => (await tx.query("SELECT code FROM lot WHERE id = $1", [fefo[0]!.lot_id])).rows[0].code))).toBe("F3");
  });

  it("skips expired batches unless told otherwise", async () => {
    await receiveStock(keeper, { productId: fries, toLocationId: main.id, qty: "4", lotCode: "OLD", expiryDate: soon(-3), unitCost: "70" });
    const before = await moveCount();
    await expect(issueStock(keeper, { productId: fries, fromLocationId: main.id, qty: "1000" })).rejects.toThrow(/expired batches aren't used/);
    expect(await moveCount()).toBe(before); // nothing was half-done
    const oldLot = (await stockReport(keeper, { productId: fries })).find((r) => r.lot_code === "OLD")!;
    await issueStock(keeper, { productId: fries, fromLocationId: main.id, qty: "4", lotId: oldLot.lot_id!, allowExpired: true });
  });

  it("a shortage changes nothing and says by how much", async () => {
    const before = await moveCount();
    await expect(issueStock(keeper, { productId: nuts, fromLocationId: main.id, qty: "5" })).rejects.toThrow("Short by 5");
    expect(await moveCount()).toBe(before);
  });

  it("untracked products are issued at their moving-average cost", async () => {
    await receiveStock(keeper, { productId: nuts, toLocationId: main.id, qty: "10", unitCost: "10" });
    await receiveStock(keeper, { productId: nuts, toLocationId: main.id, qty: "10", unitCost: "20" });
    const [m] = await issueStock(keeper, { productId: nuts, fromLocationId: main.id, qty: "5" });
    expect(m).toMatchObject({ lot_id: null, qty: "5.000000", unit_cost: "15.000000" });
  });

  it("two people issuing at once can't both take the same stock", async () => {
    await receiveStock(keeper, { productId: wings, toLocationId: main.id, qty: "10", lotCode: "W2" });
    const results = await Promise.allSettled([
      issueStock(keeper, { productId: wings, fromLocationId: main.id, qty: "8" }),
      issueStock(mgr, { productId: wings, fromLocationId: main.id, qty: "8" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await qtyAt(wings, main)).toBe(2);
  });

  it("the database itself refuses negative stock, even from raw SQL", async () => {
    const supplier = (await listLocations(boss)).find((l) => l.kind === "supplier")!;
    await expect(
      withTenant(t, (tx) =>
        tx.query(
          `INSERT INTO stock_move (tenant_id, outlet_id, product_id, from_location_id, to_location_id, qty, created_by)
           VALUES ($1,$2,$3,$4,$5,1000,$6)`,
          [t, hq, nuts, main.id, supplier.id, keeper.userId],
        ),
      ),
    ).rejects.toThrow(/insufficient stock/);
  });
});

describe("the ledger can't be tampered with", () => {
  it("the app role can add movements but not change or delete them, and can't touch balances or values", async () => {
    await expect(withTenant(t, (tx) => tx.query("UPDATE stock_move SET qty = 1"))).rejects.toThrow(/permission denied/);
    await expect(withTenant(t, (tx) => tx.query("DELETE FROM stock_move"))).rejects.toThrow(/permission denied/);
    await expect(withTenant(t, (tx) => tx.query("UPDATE stock_balance SET qty = 999"))).rejects.toThrow(/permission denied/);
    await expect(withTenant(t, (tx) => tx.query("INSERT INTO stock_balance (tenant_id, outlet_id, product_id, location_id, qty) VALUES ($1,$2,$3,$4,5)", [t, hq, nuts, main.id]))).rejects.toThrow(/permission denied/);
    await expect(withTenant(t, (tx) => tx.query("UPDATE stock_value SET value = 0"))).rejects.toThrow(/permission denied/);
  });

  it("balances always equal the sum of movements", async () => {
    const mismatches = await withAdmin(async (tx) =>
      (
        await tx.query(`
          WITH sums AS (
            SELECT tenant_id, product_id, location_id, COALESCE(lot_id, '00000000-0000-0000-0000-000000000000'::uuid) AS lk, sum(q) AS q FROM (
              SELECT tenant_id, product_id, to_location_id AS location_id, lot_id, qty AS q FROM stock_move
              UNION ALL SELECT tenant_id, product_id, from_location_id, lot_id, -qty FROM stock_move) x
            GROUP BY 1, 2, 3, 4)
          SELECT count(*)::int AS n FROM stock_balance b
          FULL JOIN sums s ON s.tenant_id = b.tenant_id AND s.product_id = b.product_id AND s.location_id = b.location_id AND s.lk = b.lot_key
          WHERE COALESCE(b.qty, 0) <> COALESCE(s.q, 0)`)
      ).rows[0].n,
    );
    expect(mismatches).toBe(0);
  });
});

describe("transfers", () => {
  it("move stock between locations and outlets; batches and costs travel with it; value is unchanged", async () => {
    const before = (await stockValuation(mgr)).find((v) => v.sku === "NUT")!;
    await transferStock(keeper, { productId: nuts, fromLocationId: main.id, toLocationId: storeB.id, qty: "7" });
    expect(await qtyAt(nuts, storeB)).toBe(7);
    const after = (await stockValuation(mgr)).find((v) => v.sku === "NUT")!;
    expect(after).toEqual(before);

    await transferStock(keeper, { productId: fries, fromLocationId: main.id, toLocationId: storeA.id, qty: "3", strategy: "fefo" });
    const row = (await stockReport(mgr, { productId: fries, locationId: storeA.id }))[0]!;
    expect(row).toMatchObject({ qty: "3.000000", expiry_date: "2097-01-01" });
  });

  it("refuses to mix a client's stock with the company's own", async () => {
    await expect(transferStock(keeper, { productId: nuts, fromLocationId: main.id, toLocationId: kfcRoom.id, qty: "1" })).rejects.toThrow("can't be mixed");
  });

  it("needs the right to create movements at BOTH outlets", async () => {
    // Can look everywhere (company-wide reader) but may only move stock at outlet A.
    const lia = await newUser(t, "lia");
    const roles = await listRoles(boss);
    const id = (n: string) => roles.find((r) => r.name === n)!.id;
    await setUserRoles(boss, lia.userId, [id("Inventory Reader"), { roleId: id("Storekeeper"), scopeId: outletA }]);
    await expect(transferStock(lia, { productId: fries, fromLocationId: storeA.id, toLocationId: storeB.id, qty: "1" })).rejects.toBeInstanceOf(ForbiddenError); // may not add to B
    await expect(transferStock(lia, { productId: fries, fromLocationId: main.id, toLocationId: storeA.id, qty: "1" })).rejects.toBeInstanceOf(ForbiddenError); // may not take from head office
    await transferStock(lia, { productId: fries, fromLocationId: storeA.id, toLocationId: (await createLocation(boss, { outletId: outletA, name: "Store A2" })).id, qty: "1" }); // within A is fine
  });

  it("people scoped to one outlet can't even see the other outlet's locations", async () => {
    await expect(transferStock(keeperA, { productId: fries, fromLocationId: storeA.id, toLocationId: storeB.id, qty: "1" })).rejects.toThrow("can't use it");
  });

  it("rejects the same place twice", async () => {
    await expect(transferStock(keeper, { productId: nuts, fromLocationId: main.id, toLocationId: main.id, qty: "1" })).rejects.toThrow("two different");
  });
});

describe("client-owned stock (cold storage rental)", () => {
  it("is received from the client, costs nothing, and stays out of the company's valuation", async () => {
    const before = await stockValuation(mgr);
    const m = await receiveStock(keeper, { productId: fries, toLocationId: kfcRoom.id, qty: "500", lotCode: "F1", expiryDate: "2099-12-31" });
    expect(m.unit_cost).toBe("0.000000");
    expect(await stockValuation(mgr)).toEqual(before);
    const kfcRows = await stockReport(mgr, { productId: fries, locationId: kfcRoom.id });
    expect(kfcRows[0]).toMatchObject({ owner_name: "KFC", qty: "500.000000", unit_cost: "0", value: "0.0000" });
  });

  it("keeps the client's batch apart from the company's batch with the same code", async () => {
    const codes = await withTenant(t, async (tx) => (await tx.query("SELECT count(*)::int AS n FROM lot WHERE code = 'F1' AND product_id = $1", [fries])).rows[0].n);
    expect(codes).toBe(2);
  });

  it("issues client stock at zero cost, and never takes company stock for it", async () => {
    const moves = await issueStock(keeper, { productId: fries, fromLocationId: kfcRoom.id, qty: "100" });
    expect(moves[0]).toMatchObject({ unit_cost: "0.000000", qty: "100.000000" });
    expect(await qtyAt(fries, kfcRoom)).toBe(400);
  });
});

describe("stock counts and reversals", () => {
  it("only managers may adjust; a count books the difference against 'Stock adjustments'", async () => {
    await expect(adjustStock(keeper, { productId: nuts, locationId: storeB.id, countedQty: "5" })).rejects.toBeInstanceOf(ForbiddenError);
    const down = await adjustStock(mgr, { productId: nuts, locationId: storeB.id, countedQty: "5" });
    expect(down).toMatchObject({ qty: "2.000000", ref_type: "count" });
    expect(await qtyAt(nuts, storeB)).toBe(5);
    const up = await adjustStock(mgr, { productId: nuts, locationId: storeB.id, countedQty: "6.5" });
    expect(up!.qty).toBe("1.500000");
    expect(await adjustStock(mgr, { productId: nuts, locationId: storeB.id, countedQty: "6.5" })).toBeNull(); // nothing to correct
    expect(await qtyAt(nuts, storeB)).toBe(6.5);
  });

  it("a count of a batch-tracked product names the batch", async () => {
    await expect(adjustStock(mgr, { productId: fries, locationId: storeA.id, countedQty: "1" })).rejects.toThrow("Choose the batch");
    const lotId = (await stockReport(mgr, { productId: fries, locationId: storeA.id }))[0]!.lot_id!;
    await adjustStock(mgr, { productId: fries, locationId: storeA.id, lotId, countedQty: "2.5" });
    expect(await qtyAt(fries, storeA)).toBe(2.5);
  });

  it("a movement can be reversed once; reversals can't be reversed; the stock must still be there", async () => {
    const [m] = await transferStock(keeper, { productId: nuts, fromLocationId: storeB.id, toLocationId: main.id, qty: "2" });
    await expect(reverseMove(keeper, m!.id)).rejects.toBeInstanceOf(ForbiddenError);
    const rev = await reverseMove(mgr, m!.id);
    expect(rev).toMatchObject({ reverses_move_id: m!.id, from_location_id: main.id, to_location_id: storeB.id });
    await expect(reverseMove(mgr, m!.id)).rejects.toThrow("already been reversed");
    await expect(reverseMove(mgr, rev.id)).rejects.toThrow("can't be reversed");

    const rec = await receiveStock(keeper, { productId: nuts, toLocationId: storeB.id, qty: "3", unitCost: "10" });
    await issueStock(keeper, { productId: nuts, fromLocationId: storeB.id, qty: String(await qtyAt(nuts, storeB)) });
    await expect(reverseMove(mgr, rec.id)).rejects.toThrow("enough stock");
  });
});

describe("who sees what", () => {
  it("outlet-scoped storekeepers see only their outlet's stock and movements", async () => {
    const rows = await stockReport(keeperA);
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.outlet_id))).toEqual(new Set([outletA]));
    const moves = await listMoves(keeperA, { limit: 200 });
    expect(moves.length).toBeGreaterThan(0);
    expect(new Set(moves.map((m) => m.outlet_id))).toEqual(new Set([outletA]));
    expect(new Set((await stockReport(reader)).map((r) => r.location_name)).size).toBeGreaterThan(1);
  });

  it("costs and values are hidden unless you may view them", async () => {
    const asKeeper = (await stockReport(keeper))[0]!;
    expect(asKeeper).not.toHaveProperty("unit_cost");
    expect(asKeeper).not.toHaveProperty("value");
    expect((await listMoves(keeper))[0]).not.toHaveProperty("unit_cost");
    expect((await stockReport(mgr))[0]).toHaveProperty("unit_cost");
    expect((await listMoves(mgr))[0]).toHaveProperty("unit_cost");
    await expect(stockValuation(keeper)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(stockValuation(reader)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("readers can look but not move stock", async () => {
    await expect(receiveStock(reader, { productId: nuts, toLocationId: main.id, qty: "1" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(issueStock(reader, { productId: nuts, fromLocationId: main.id, qty: "1" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("only managers manage locations", async () => {
    await expect(createLocation(keeper, { outletId: outletA, name: "Nope" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createLocation(mgr, { outletId: outletA, name: "Store A" })).rejects.toThrow("already has a location");
    const loc = await createLocation(mgr, { outletId: outletA, name: "Chiller" });
    expect((await renameLocation(mgr, loc.id, { name: "Chiller 2" })).name).toBe("Chiller 2");
    await renameLocation(mgr, loc.id, { isActive: false });
    await expect(receiveStock(keeper, { productId: nuts, toLocationId: loc.id, qty: "1" })).rejects.toThrow("switched off");
  });

  it("another company can't see this company's stock", async () => {
    const other = await newTenant("inv-other");
    await installModules(other, catalogue, ["inventory"]);
    const o = await newUser(other, "otto", "Owner");
    const roles = await listRoles(o);
    await setUserRoles(o, o.userId, [roles.find((r) => r.name === "Owner")!.id, roles.find((r) => r.name === "Inventory Manager")!.id]);
    expect(await stockReport(o)).toEqual([]);
    expect(await listMoves(o)).toEqual([]);
  });
});

describe("expiry report", () => {
  it("lists batches expiring within a number of days, including expired ones", async () => {
    await receiveStock(keeper, { productId: fries, toLocationId: main.id, qty: "2", lotCode: "SOON", expiryDate: soon(5), unitCost: "100" });
    await receiveStock(keeper, { productId: fries, toLocationId: main.id, qty: "2", lotCode: "GONE", expiryDate: soon(-2), unitCost: "100" });
    const rows = await stockReport(keeper, { expiringWithinDays: 30 });
    expect(rows.map((r) => r.lot_code).sort()).toEqual(["GONE", "SOON"]);
  });
});

describe("history is kept: uninstall is refused, disabling is not", () => {
  it("explains what will be kept and refuses to delete the ledger", async () => {
    const preview = await withTenant(t, (tx) => planUninstall(tx, catalogue, "inventory"));
    expect(preview.keptRecords.map((k) => k.table).sort()).toEqual(["stock_balance", "stock_move", "stock_value"]);
    await expect(uninstallModule(t, catalogue, "inventory")).rejects.toThrow(/part of your history/);
    expect(await disableModule(t, catalogue, "inventory")).toEqual(["inventory"]);
    await installModules(t, catalogue, ["inventory"]); // enable again
    expect((await stockReport(mgr)).length).toBeGreaterThan(0);
  });

  it("a company that never moved stock can uninstall cleanly", async () => {
    const fresh = await newTenant("inv-clean");
    await installModules(fresh, catalogue, ["inventory"]);
    expect(await uninstallModule(fresh, catalogue, "inventory")).toEqual(["inventory"]);
  });
});
