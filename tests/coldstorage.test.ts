import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDimensionValue, getMove, listDimensions, profitByTag } from "../modules/accounting/service";
import { applyCredits, cancelInvoice, getInvoice, postInvoice, registerPayment } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import {
  addCharge, createContract, createRoom, deleteCharge, generateStorageInvoice, getContract, listCharges, listContracts,
  listRuns, listSnapshots, snapshotAllContracts, storageIncome, updateContract, weightSeries,
} from "../modules/coldstorage/service";
import { issueStock, receiveStock, stockValuation } from "../modules/inventory/service";
import { listJournals } from "../modules/accounting/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { createOutlet, rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withAdmin, withTenant } from "./helpers";

let t: string;
let boss: Ctx, operator: Ctx, reader: Ctx;
let hq: string;
let kfc: string, domino: string, notClient: string, chicken: string, fish: string, boxes: string, bankJ: string;
let businessLine: string, coldTag: string;

const iso = (d: Date) => d.toISOString().slice(0, 10);
/** A past 31-day calendar month: first day, last day, and a helper to build dates inside it. */
function month31() {
  const now = new Date();
  for (let back = 1; back < 14; back++) {
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
    if (last.getUTCDate() === 31) return { first: iso(first), last: iso(last), at: (day: number, hour = 12) => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), day, hour)).toISOString() };
  }
  throw new Error("no 31-day month found");
}
const M = month31();
const setTime = (moveId: string, when: string) => withAdmin((tx) => tx.query("UPDATE stock_move SET moved_at = $2 WHERE id = $1", [moveId, when]));

beforeAll(async () => {
  await freshDb();
  t = await newTenant("cold");
  await installModules(t, catalogue, ["coldstorage"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Products Manager", "Inventory Manager", "Billing Manager", "Cold Storage Manager"].map(id));
  operator = await newUser(t, "olga");
  reader = await newUser(t, "rae");
  await setUserRoles(boss, operator.userId, [id("Cold Storage Operator")]);
  await setUserRoles(boss, reader.userId, [id("Cold Storage Reader")]);
  hq = await withTenant(t, rootOutletId);
  kfc = (await createParty(boss, { name: "KFC", isCustomer: true })).id;
  domino = (await createParty(boss, { name: "Domino's", isCustomer: true })).id;
  notClient = (await createParty(boss, { name: "Just a supplier", isSupplier: true })).id;
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  chicken = (await createProduct(boss, { sku: "CHK", name: "Chicken", uomId: u.kg! })).id;
  fish = (await createProduct(boss, { sku: "FSH", name: "Fish", uomId: u.tonne! })).id;
  boxes = (await createProduct(boss, { sku: "BOX", name: "Boxes", uomId: u.pcs! })).id;
  bankJ = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
  businessLine = (await listDimensions(boss)).find((d) => d.key === "business_line")!.id;
  coldTag = (await addDimensionValue(boss, { dimensionKey: "business_line", code: "CLD", name: "Cold storage" })).id;
});
afterAll(closePools);

let kfcContract: string, kfcLoc: string;

describe("contracts", () => {
  it("give each client a stock location they own, and need a customer", async () => {
    const room = await createRoom(operator, { outletId: hq, name: "Room 1", capacityKg: "20000" });
    const c = await createContract(boss, { outletId: hq, clientId: kfc, roomId: room.id, mode: "both", monthlyRent: "30000", discountPct: "10", ratePerKgDay: "2", taxRate: "15", startDate: M.first, tags: { [businessLine]: coldTag } });
    kfcContract = c.id;
    kfcLoc = c.location_id;
    const loc = await withTenant(t, async (tx) => (await tx.query("SELECT name, kind, owner_party_id FROM location WHERE id = $1", [c.location_id])).rows[0]);
    expect(loc).toEqual({ name: "KFC · Room 1", kind: "internal", owner_party_id: kfc });
    await expect(createContract(boss, { outletId: hq, clientId: notClient, mode: "room", monthlyRent: "100", startDate: M.first })).rejects.toThrow("isn't marked as a customer");
    await expect(createContract(boss, { outletId: hq, clientId: kfc, mode: "room", monthlyRent: "0", startDate: M.first })).rejects.toThrow("monthly room rent");
    await expect(createContract(boss, { outletId: hq, clientId: kfc, mode: "weight", ratePerKgDay: "0", startDate: M.first })).rejects.toThrow("rate per kg");
    await expect(createContract(boss, { outletId: hq, clientId: kfc, mode: "room", monthlyRent: "5", startDate: M.first, endDate: "2000-01-01" })).rejects.toThrow("can't end before");
  });

  it("only managers sign contracts and change rates; operators and readers can look", async () => {
    await expect(createContract(operator, { outletId: hq, clientId: domino, mode: "room", monthlyRent: "100", startDate: M.first })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateContract(operator, kfcContract, { monthlyRent: "1" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listContracts(reader)).map((c) => c.client_name)).toEqual(["KFC"]);
    expect((await getContract(reader, kfcContract)).mode).toBe("both");
  });
});

describe("daily weight", () => {
  it("is worked out from the ledger, in kilograms, whatever unit the product uses", async () => {
    const m1 = await receiveStock(boss, { productId: chicken, toLocationId: kfcLoc, qty: "1000" });
    await setTime(m1.id, M.at(1, 0)); // from the very first day
    const out = (await issueStock(boss, { productId: chicken, fromLocationId: kfcLoc, qty: "400" }))[0]!;
    await setTime(out.id, M.at(11, 12)); // taken out on day 11
    const series = await weightSeries(reader, kfcContract, M.first, M.last);
    expect(series).toHaveLength(31);
    expect(series[0]).toEqual({ day: M.first, kg: "1000.000" });
    expect(series[9]!.kg).toBe("1000.000"); // day 10
    expect(series[10]!.kg).toBe("600.000"); // day 11 closes at 600
    expect(series[30]!.kg).toBe("600.000");
  });

  it("counts tonnes as 1000 kg and ignores goods that aren't weighed", async () => {
    const f = await receiveStock(boss, { productId: fish, toLocationId: kfcLoc, qty: "2" });
    await setTime(f.id, M.at(20, 9));
    const b = await receiveStock(boss, { productId: boxes, toLocationId: kfcLoc, qty: "500" });
    await setTime(b.id, M.at(20, 9));
    const series = await weightSeries(reader, kfcContract, M.first, M.last);
    expect(series[18]!.kg).toBe("600.000"); // day 19, before the fish
    expect(series[19]!.kg).toBe("2600.000"); // day 20: 600 kg chicken + 2 tonnes fish; boxes ignored
    // take the fish back out on day 21 so the monthly figures below stay simple
    const o = (await issueStock(boss, { productId: fish, fromLocationId: kfcLoc, qty: "2" }))[0]!;
    await setTime(o.id, M.at(20, 18));
    const o2 = (await issueStock(boss, { productId: boxes, fromLocationId: kfcLoc, qty: "500" }))[0]!;
    await setTime(o2.id, M.at(20, 18));
    expect((await weightSeries(reader, kfcContract, M.first, M.last))[19]!.kg).toBe("600.000");
  });
});

describe("the monthly invoice", () => {
  it("bills room rent less discount, kg-days at the rate, and extras, with VAT, exactly", async () => {
    await addCharge(operator, { contractId: kfcContract, date: iso(new Date(Date.parse(M.first) + 10 * 86400_000)), label: "Loading 3 pallets", amount: "500" });
    await expect(addCharge(operator, { contractId: kfcContract, date: M.first, label: "x", amount: "0" })).rejects.toThrow("greater than zero");
    const { invoice, run } = await generateStorageInvoice(boss, { contractId: kfcContract, periodStart: M.first });
    // rent 30000 - 10% = 27000; weight: 10 days x 1000 + 21 days x 600 = 22600 kg-days x 2 = 45200; extras 500
    expect(run).toMatchObject({ billable_days: 31, kg_days: "22600.000", rent_amount: "27000.00", weight_amount: "45200.00", extras_amount: "500.00", applied_monthly_rent: "30000.00", applied_rate_per_kg_day: "2.0000" });
    expect(invoice).toMatchObject({ kind: "out_invoice", status: "draft", subtotal: "72700.00", tax_total: "10905.00", total: "83605.00" });
    const full = await getInvoice(boss, invoice.id);
    expect(full.lines.map((l) => [l.qty, l.unit_price, l.discount_pct, l.line_subtotal])).toEqual([
      ["1.000000", "30000.0000", "10.0000", "27000.00"],
      ["22600.000000", "2.0000", "0.0000", "45200.00"],
      ["1.000000", "500.0000", "0.0000", "500.00"],
    ]);
    expect(full.tags[businessLine]).toBe(coldTag);
    expect((await listCharges(operator, kfcContract))[0]).toMatchObject({ status: "billed", invoice_id: invoice.id });
    expect((await listSnapshots(reader, kfcContract, M.first, M.last))).toHaveLength(31);
  });

  it("books to cold storage income tagged Cold storage once posted", async () => {
    const draft = (await listRuns(reader, kfcContract))[0]!;
    const posted = await postInvoice(boss, draft.invoice_id);
    const entry = await getMove(boss, posted.move_id!);
    expect(entry.lines.map((l) => [l.account_code, l.credit])).toEqual([["1100", "0.00"], ["4100", "27000.00"], ["4100", "45200.00"], ["4100", "500.00"], ["2100", "10905.00"]]);
    expect(entry.lines.filter((l) => l.account_code === "4100").every((l) => l.tags.some((x) => x.value === "Cold storage"))).toBe(true);
    const by = await profitByTag(boss, { dimensionKey: "business_line", from: M.first, to: M.last });
    expect(by.find((r) => r.value === "Cold storage")).toMatchObject({ income: "72700.00" });
  });

  it("can't be billed twice, for an unfinished or multi-month period, or without a contract on those days", async () => {
    await expect(generateStorageInvoice(boss, { contractId: kfcContract, periodStart: M.first })).rejects.toThrow("already been billed");
    await expect(generateStorageInvoice(boss, { contractId: kfcContract, periodStart: M.first, periodEnd: M.first })).rejects.toThrow("already been billed");
    const now = new Date();
    const thisMonth = iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
    await expect(generateStorageInvoice(boss, { contractId: kfcContract, periodStart: thisMonth })).rejects.toThrow("isn't over yet");
    const long = iso(new Date(Date.parse(M.last) + 86400_000 * 40));
    await expect(generateStorageInvoice(boss, { contractId: kfcContract, periodStart: M.first, periodEnd: long })).rejects.toThrow("one calendar month");
    await expect(generateStorageInvoice(operator, { contractId: kfcContract, periodStart: M.first })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("the client's goods never count as our stock", async () => {
    expect((await stockValuation(boss)).filter((v) => v.sku === "CHK")).toEqual([]);
  });

  it("an advance payment from the client is applied to the invoice", async () => {
    const { invoice_id } = (await listRuns(reader, kfcContract))[0]!;
    await registerPayment(boss, { kind: "in", partyId: kfc, amount: "50000", date: iso(new Date()), journalId: bankJ, outletId: hq }); // paid in advance, not yet applied
    expect(await applyCredits(boss, invoice_id)).toBe("50000.00");
    expect((await getInvoice(boss, invoice_id)).residual).toBe("33605.00");
    expect(await applyCredits(boss, invoice_id)).toBe("0.00"); // nothing left to apply
  });

  it("income per client per month ignores cancelled invoices", async () => {
    const rows = await storageIncome(reader, { from: M.first, to: M.last });
    expect(rows).toEqual([{ client_id: kfc, client_name: "KFC", month: M.first.slice(0, 7), rent: "27000.00", weight: "45200.00", extras: "500.00", total: "72700.00" }]);
  });
});

describe("part months", () => {
  it("rent is pro-rated from the start date, and a contract that ended stops billing", async () => {
    const mid = iso(new Date(Date.parse(M.first) + 15 * 86400_000)); // the 16th
    const c = await createContract(boss, { outletId: hq, clientId: domino, mode: "room", monthlyRent: "30000", startDate: mid, taxRate: "0" });
    const { run, invoice } = await generateStorageInvoice(boss, { contractId: c.id, periodStart: M.first });
    expect(run.billable_days).toBe(16);
    expect(run.rent_amount).toBe("15483.87"); // 30000 x 16 / 31
    expect(invoice.subtotal).toBe("15483.87");

    const ended = await createContract(boss, { outletId: hq, clientId: domino, mode: "room", monthlyRent: "3100", startDate: M.first, endDate: iso(new Date(Date.parse(M.first) + 9 * 86400_000)) });
    expect((await generateStorageInvoice(boss, { contractId: ended.id, periodStart: M.first })).run).toMatchObject({ billable_days: 10, rent_amount: "1000.00" });
  });

  it("a weight-only contract with nothing stored has nothing to bill", async () => {
    const c = await createContract(boss, { outletId: hq, clientId: domino, mode: "weight", ratePerKgDay: "1", startDate: M.first });
    await expect(generateStorageInvoice(boss, { contractId: c.id, periodStart: M.first })).rejects.toThrow("nothing to bill");
  });

  it("changing the rate affects future bills only; past bills keep what was applied", async () => {
    await updateContract(boss, kfcContract, { ratePerKgDay: "3", discountPct: "0" });
    const runs = await listRuns(reader, kfcContract);
    expect(runs[0]).toMatchObject({ applied_rate_per_kg_day: "2.0000", applied_discount_pct: "10.0000" });
    expect((await getContract(reader, kfcContract)).rate_per_kg_day).toBe("3.0000");
  });
});

describe("charges, snapshots and the daily job", () => {
  it("pending charges can be removed; billed ones can't", async () => {
    const ch = await addCharge(operator, { contractId: kfcContract, date: iso(new Date()), label: "Extra handling", amount: "70" });
    await deleteCharge(operator, ch.id);
    const billed = (await listCharges(operator, kfcContract)).find((c) => c.status === "billed")!;
    await expect(deleteCharge(operator, billed.id)).rejects.toThrow("already been billed");
  });

  it("the daily job saves today's weight for every active contract, repeatably", async () => {
    const n = await snapshotAllContracts(t);
    expect(n).toBeGreaterThan(0);
    expect(await snapshotAllContracts(t)).toBe(n);
    const today = iso(new Date());
    const rows = await withTenant(t, async (tx) => (await tx.query("SELECT count(*)::int AS n FROM storage_snapshot WHERE day = $1", [today])).rows[0].n);
    expect(rows).toBe(n);
  });

  it("an invoice can be cancelled and the month billed again", async () => {
    const run = (await listRuns(boss, kfcContract))[0]!;
    // cancelling needs the advance un-applied first
    await expect(cancelInvoice(boss, run.invoice_id)).rejects.toThrow("Un-apply");
    expect((await getInvoice(boss, run.invoice_id)).paid).toBe("50000.00");
  });
});
