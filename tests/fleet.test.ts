import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDimensionValue, getMove, listAccounts, listDimensions, listJournals, partyBalances, trialBalance } from "../modules/accounting/service";
import { getInvoice, postInvoice } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import {
  completeTrip, createVehicle, crewBalances, deleteDraftTrip, getTrip, giveAdvance, listTrips, listVehicles, payCrew, saveTrip, updateVehicle, vanProfit,
} from "../modules/fleet/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules, uninstallModule } from "../src/platform/modules/installer";
import { createOutlet, rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, dispatcher: Ctx, reader: Ctx;
let hq: string, outletA: string;
let van1: string, van2: string, client: string, notClient: string, driver: string, helper: string, cashJ: string, bankJ: string;
const TODAY = new Date().toISOString().slice(0, 10);
const bal = async (code: string) => (await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? "0.00";

const trip = (c: Ctx, extra: Record<string, unknown> = {}) =>
  saveTrip(c, { outletId: hq, vehicleId: van1, clientId: client, route: "Dhaka to Chattogram", tripDate: TODAY, price: "20000", taxRate: "15", costs: [{ kind: "fuel", amount: "3000" }, { kind: "toll", amount: "500" }], crew: [{ partyId: driver, role: "driver", amount: "1500" }, { partyId: helper, role: "helper", amount: "800" }], ...extra });

beforeAll(async () => {
  await freshDb();
  t = await newTenant("fleet");
  await installModules(t, catalogue, ["fleet"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Billing Manager", "Fleet Manager"].map(id));
  dispatcher = await newUser(t, "dani");
  reader = await newUser(t, "rae");
  await setUserRoles(boss, dispatcher.userId, [id("Dispatcher")]);
  await setUserRoles(boss, reader.userId, [id("Fleet Reader")]);
  hq = await withTenant(t, rootOutletId);
  outletA = await createOutlet(boss, { parentId: hq, kind: "outlet", name: "Outlet A" });
  client = (await createParty(boss, { name: "KFC", isCustomer: true })).id;
  notClient = (await createParty(boss, { name: "Supplier only", isSupplier: true })).id;
  driver = (await createParty(boss, { name: "Karim Driver", isSupplier: true })).id;
  helper = (await createParty(boss, { name: "Rahim Helper", isSupplier: true })).id;
  const j = Object.fromEntries((await listJournals(boss)).map((x) => [x.code, x.id]));
  cashJ = j.CSH!;
  bankJ = j.BNK!;
  await addDimensionValue(boss, { dimensionKey: "business_line", code: "TRN", name: "Transport" });
  van1 = (await createVehicle(boss, { outletId: hq, regNo: "DHAKA-METRO-11", name: "Freezer van 1", capacityKg: "3000", purchaseCost: "2500000", purchasedOn: "2025-01-10" })).id;
  van2 = (await createVehicle(boss, { outletId: hq, regNo: "DHAKA-METRO-22", capacityKg: "2000" })).id;
});
afterAll(closePools);

describe("vans", () => {
  it("each van gets its own tag in the 'Vehicle' category", async () => {
    const dim = (await listDimensions(boss)).find((d) => d.key === "vehicle")!;
    expect(dim.values.map((v) => v.name).sort()).toEqual(["DHAKA-METRO-11 · Freezer van 1", "DHAKA-METRO-22"]);
    expect((await listVehicles(reader)).map((v) => v.reg_no)).toEqual(["DHAKA-METRO-11", "DHAKA-METRO-22"]);
  });

  it("registrations are unique; only managers add or change vans", async () => {
    await expect(createVehicle(boss, { outletId: hq, regNo: "DHAKA-METRO-11" })).rejects.toThrow("already exists");
    await expect(createVehicle(dispatcher, { outletId: hq, regNo: "X-1" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateVehicle(dispatcher, van1, { name: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createVehicle(boss, { outletId: hq, regNo: "X-2", capacityKg: "-5" })).rejects.toThrow("capacity");
  });
});

describe("planning a trip", () => {
  it("is a draft with costs and crew pay, and can be edited and deleted", async () => {
    const d = await trip(dispatcher);
    expect(d).toMatchObject({ status: "draft", number: null, route: "Dhaka to Chattogram" });
    const full = await getTrip(dispatcher, d.id);
    expect(full.costs.map((c) => [c.kind, c.amount])).toEqual([["fuel", "3000.00"], ["toll", "500.00"]]);
    expect(full.crew.map((c) => [c.person, c.role, c.amount])).toEqual([["Karim Driver", "driver", "1500.00"], ["Rahim Helper", "helper", "800.00"]]);
    const e = await saveTrip(dispatcher, { id: d.id, outletId: hq, vehicleId: van1, route: "Changed", tripDate: TODAY, costs: [], crew: [] });
    expect(e.route).toBe("Changed");
    await deleteDraftTrip(dispatcher, d.id);
  });

  it("validates the client, the van and the pay", async () => {
    await expect(trip(dispatcher, { clientId: notClient })).rejects.toThrow("isn't marked as a customer");
    await expect(trip(dispatcher, { crew: [{ partyId: driver, role: "driver", amount: "100", advanceDeducted: "200" }] })).rejects.toThrow("more than the trip pay");
    await expect(trip(dispatcher, { costs: [{ kind: "fuel", amount: "0" }] })).rejects.toThrow("greater than zero");
    await expect(trip(dispatcher, { route: " " })).rejects.toThrow("route");
    await updateVehicle(boss, van2, { sold: true });
    await expect(trip(dispatcher, { vehicleId: van2 })).rejects.toThrow("has been sold");
    await updateVehicle(boss, van2, { sold: false });
  });
});

describe("completing a trip", () => {
  let tripId: string;
  it("books company-paid costs and crew pay tagged with the van and Transport, and drafts the client's invoice", async () => {
    const d = await trip(dispatcher, { costs: [{ kind: "fuel", amount: "3000" }, { kind: "toll", amount: "500" }, { kind: "other", amount: "200", paidBy: "client" }] });
    tripId = d.id;
    await expect(completeTrip(dispatcher, d.id)).rejects.toBeInstanceOf(ForbiddenError);
    const done = await completeTrip(boss, d.id, { paidJournalId: cashJ });
    expect(done).toMatchObject({ status: "done", number: "TRP-00001" });

    const costEntry = await getMove(boss, done.cost_move_id!);
    expect(costEntry.lines.map((l) => [l.account_code, l.debit, l.credit])).toEqual([["5200", "3000.00", "0.00"], ["5210", "500.00", "0.00"], ["1000", "0.00", "3500.00"]]); // the client-paid 200 is not our expense
    const tagged = (l: { tags: { dimension: string; value: string }[] }) => l.tags.map((x) => `${x.dimension}:${x.value}`).sort();
    expect(tagged(costEntry.lines[0]!)).toEqual(["Business line:Transport", "Vehicle:DHAKA-METRO-11 · Freezer van 1"]);

    const crewEntry = await getMove(boss, done.crew_move_id!);
    expect(crewEntry.lines.map((l) => [l.account_code, l.party_name ?? "", l.debit, l.credit])).toEqual([
      ["5300", "", "1500.00", "0.00"], ["2300", "Karim Driver", "0.00", "1500.00"], ["5300", "", "800.00", "0.00"], ["2300", "Rahim Helper", "0.00", "800.00"],
    ]);
    const inv = await getInvoice(boss, done.invoice_id!);
    expect(inv).toMatchObject({ status: "draft", total: "23000.00", party_name: "KFC" });
    expect(inv.lines[0]!.description).toContain("DHAKA-METRO-11");
    expect(Object.keys(inv.tags)).toHaveLength(2);
    const posted = await postInvoice(boss, inv.id);
    const e = await getMove(boss, posted.move_id!);
    expect(e.lines.find((l) => l.account_code === "4200")!.credit).toBe("20000.00"); // transport income
  });

  it("a completed trip is frozen, including in the database", async () => {
    await expect(completeTrip(boss, tripId)).rejects.toThrow("already completed");
    await expect(saveTrip(boss, { id: tripId, outletId: hq, vehicleId: van1, route: "x", tripDate: TODAY })).rejects.toThrow("can't be changed");
    await expect(deleteDraftTrip(boss, tripId)).rejects.toThrow("can't be deleted");
    await expect(withTenant(t, (tx) => tx.query("UPDATE trip_cost SET amount = 1 WHERE trip_id = $1", [tripId]))).rejects.toThrow(/not a draft/);
    await expect(withTenant(t, (tx) => tx.query("UPDATE trip SET price = 1 WHERE id = $1", [tripId]))).rejects.toThrow(/cannot be changed/);
  });

  it("trips without a client or price make no invoice", async () => {
    const own = await completeTrip(boss, (await trip(boss, { clientId: undefined, price: "0", crew: [] })).id, { paidJournalId: cashJ });
    expect(own.invoice_id).toBeNull();
    expect(own.crew_move_id).toBeNull();
    const none = await completeTrip(boss, (await trip(boss, { costs: [], crew: [] })).id);
    expect(none.cost_move_id).toBeNull();
  });
});

describe("crew advances and pay", () => {
  it("an advance is cash out now and is deducted from the next trip's pay", async () => {
    await expect(giveAdvance(dispatcher, { partyId: driver, amount: "1000", date: TODAY, journalId: cashJ, outletId: hq })).rejects.toBeInstanceOf(ForbiddenError);
    await giveAdvance(boss, { partyId: driver, amount: "1000", date: TODAY, journalId: cashJ, outletId: hq, note: "before the trip" });
    expect((await crewBalances(reader)).find((c) => c.person === "Karim Driver")).toMatchObject({ advance: "1000.00" });

    await expect(trip(boss, { crew: [{ partyId: driver, role: "driver", amount: "1500", advanceDeducted: "1000" }] }).then((d) => completeTrip(boss, d.id, { paidJournalId: cashJ }))).resolves.toBeDefined();
    const bals = await crewBalances(reader);
    const karim = bals.find((c) => c.person === "Karim Driver")!;
    expect(karim.advance).toBe("0.00"); // fully deducted
    expect(karim.owed).toBe("2000.00"); // 1500 from the first trip + (1500 - 1000) from this one
  });

  it("can't deduct more advance than was given", async () => {
    const d = await trip(boss, { crew: [{ partyId: helper, role: "helper", amount: "800", advanceDeducted: "300" }] });
    await expect(completeTrip(boss, d.id, { paidJournalId: cashJ })).rejects.toThrow("hasn't been given that much in advance");
    expect((await getTrip(boss, d.id)).status).toBe("draft"); // nothing half-booked
  });

  it("paying crew clears what is owed, and never more", async () => {
    const owedBefore = (await crewBalances(reader)).find((c) => c.person === "Karim Driver")!.owed;
    await expect(payCrew(boss, { partyId: driver, amount: "99999", date: TODAY, journalId: bankJ, outletId: hq })).rejects.toThrow("more than is owed");
    await expect(payCrew(dispatcher, { partyId: driver, amount: "10", date: TODAY, journalId: bankJ, outletId: hq })).rejects.toBeInstanceOf(ForbiddenError);
    await payCrew(boss, { partyId: driver, amount: owedBefore, date: TODAY, journalId: bankJ, outletId: hq });
    expect((await crewBalances(reader)).find((c) => c.person === "Karim Driver")!.owed).toBe("0.00");
    expect(await bal("1170")).toBe("0.00"); // advances fully repaid through trip pay
  });
});

describe("profit per van", () => {
  it("comes from the ledger: invoices, costs and crew pay tagged with each van", async () => {
    // A second van does one trip so the two can be compared.
    const d = await saveTrip(boss, { outletId: hq, vehicleId: van2, clientId: client, route: "Dhaka to Sylhet", tripDate: TODAY, price: "10000", taxRate: "0", costs: [{ kind: "fuel", amount: "2000" }], crew: [{ partyId: driver, role: "driver", amount: "1000" }] });
    const done = await completeTrip(boss, d.id, { paidJournalId: cashJ });
    await postInvoice(boss, done.invoice_id!);
    const rows = await vanProfit(reader, { from: TODAY, to: TODAY });
    const v1 = rows.find((r) => r.reg_no === "DHAKA-METRO-11")!;
    const v2 = rows.find((r) => r.reg_no === "DHAKA-METRO-22")!;
    expect(v2).toMatchObject({ trips: 1, income: "10000.00", expense: "3000.00", profit: "7000.00" });
    expect(v1.trips).toBeGreaterThan(0);
    expect(Number(v1.income) - Number(v1.expense)).toBe(Number(v1.profit));
    // The tagged lines add up to the whole ledger's transport income and trip costs.
    const total = rows.reduce((n, r) => n + Number(r.income), 0);
    expect(total).toBe(30000); // 20000 (first van) + 10000 (second)
  });
});

describe("access", () => {
  it("readers read, dispatchers plan, only managers finish; scoped dispatchers keep to their outlet; other companies see nothing", async () => {
    await expect(trip(reader)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listTrips(reader)).total).toBeGreaterThan(0);
    const lia = await newUser(t, "lia");
    const dispatcherRole = (await listRoles(boss)).find((r) => r.name === "Dispatcher")!.id;
    await setUserRoles(boss, lia.userId, [{ roleId: dispatcherRole, scopeId: outletA }]);
    await expect(trip(lia)).rejects.toThrow(); // head-office van and outlet
    expect(new Set((await listTrips(lia, { pageSize: 100 })).rows.map((r) => r.outlet_id)).size).toBe(0);

    const other = await newTenant("fleet-o");
    await installModules(other, catalogue, ["fleet"]);
    const o = await newUser(other, "olly", "Owner");
    const or = await listRoles(o);
    await setUserRoles(o, o.userId, ["Owner", "Fleet Manager", "Chief Accountant"].map((n) => or.find((r) => r.name === n)!.id));
    expect(await listVehicles(o)).toEqual([]);
    expect((await listTrips(o)).total).toBe(0);
    expect((await partyBalances(o, "receivable", TODAY))).toEqual([]);
    expect((await listAccounts(o)).length).toBeGreaterThan(20);
  });

  it("history is kept: fleet can't be uninstalled once trips exist", async () => {
    await expect(uninstallModule(t, catalogue, "fleet")).rejects.toThrow(/part of your history/);
  });
});
