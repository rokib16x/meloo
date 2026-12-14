import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDimensionValue, getMove, listAccounts, listDimensions, listJournals, postMove, saveDraftMove } from "../modules/accounting/service";
import { saveAnalyticModel } from "../modules/accounting/analytic";
import { amendTaxReturn, fileTaxReturn, listTaxReturns, taxAmendmentPreview } from "../modules/accounting/tax_return";
import { draftCreditNote, getInvoice, postInvoice, registerPayment, saveInvoice, setCashRounding, unallocate } from "../modules/billing/service";
import { saveProductModel } from "../modules/billing/analytic";
import { mushak63, saveCompany } from "../modules/billing/mushak";
import { addressesByParty, createParty, listAddresses, saveAddress, setAddressActive } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, clerk: Ctx, reader: Ctx;
let hq: string, bank: string, gen: string, bl: string, trd: string, cld: string, cust: string, supp: string, rentProduct: string;
let a: Record<string, string>;
const Y = String(new Date().getUTCFullYear() - 1);

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("seventh");
  await installModules(t, catalogue, ["billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Billing Manager", "Products Manager"].map(id));
  clerk = await newUser(t, "cleo");
  await setUserRoles(boss, clerk.userId, [id("Billing Manager"), id("Contacts Manager")]);
  reader = await newUser(t, "rae");
  await setUserRoles(boss, reader.userId, [id("Invoicing Reader"), id("Contacts Reader")]);
  hq = await withTenant(t, rootOutletId);
  const journals = await listJournals(boss);
  bank = journals.find((j) => j.code === "BNK")!.id;
  gen = journals.find((j) => j.code === "GEN")!.id;
  a = Object.fromEntries((await listAccounts(boss)).map((x) => [x.code, x.id]));
  bl = (await listDimensions(boss)).find((d) => d.key === "business_line")!.id;
  trd = (await addDimensionValue(boss, { dimensionKey: "business_line", code: "TRD", name: "Trading" })).id;
  cld = (await addDimensionValue(boss, { dimensionKey: "business_line", code: "CLD", name: "Cold storage" })).id;
  cust = (await createParty(boss, { name: "Rahim Traders", isCustomer: true })).id;
  supp = (await createParty(boss, { name: "Paper Mill", isSupplier: true })).id;
  const u = (await listUnits(boss)).units;
  rentProduct = (await createProduct(boss, { sku: "RENT", name: "Chamber rent", uomId: u[0]!.id, cost: "0", salePrice: "500", kind: "service" })).id;
});
afterAll(closePools);

const invoice = (lines: Record<string, unknown>[], extra: Record<string, unknown> = {}) =>
  saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: `${Y}-05-02`, lines: lines as never, ...extra });
const tagsOf = async (moveId: string, account: string) =>
  (await getMove(boss, moveId)).lines.filter((l) => l.account_id === a[account]).flatMap((l) => l.tags.map((x) => `${x.value} ${Number(x.share)}`)).sort();

describe("paying less and writing off the rest", () => {
  it("marks the invoice paid, books the gap to the chosen account, and un-applying reverses it", async () => {
    const inv = await postInvoice(boss, (await invoice([{ description: "Goods", accountId: a["4000"], qty: "1", unitPrice: "1000", taxRate: "0" }])).id);
    const pay = (extra: Record<string, unknown>) => registerPayment(boss, { kind: "in", partyId: cust, amount: "990", date: `${Y}-05-10`, journalId: bank, outletId: hq, allocations: [{ invoiceId: inv.id, amount: "990" }], ...extra });
    await expect(pay({ writeOffAccountId: a["1010"] })).rejects.toThrow(/not a receivable, payable, bank or cash/);
    await pay({ writeOffAccountId: a["5700"], writeOffLabel: "Bank charges" });
    const after = await getInvoice(boss, inv.id);
    expect(after.residual).toBe("0.00");
    const wo = after.allocations.find((x) => x.other_kind === "writeoff")!;
    expect(wo).toMatchObject({ amount: "10.00", from_number: "Bank charges" });
    const entry = await getMove(boss, wo.other_id);
    expect(entry.lines.map((l) => [l.account_id === a["5700"] ? "charges" : l.account_id === a["1100"] ? "receivable" : "?", l.debit, l.credit]).sort()).toEqual([["charges", "10.00", "0.00"], ["receivable", "0.00", "10.00"]]);

    await unallocate(boss, wo.id);
    expect((await getInvoice(boss, inv.id)).residual).toBe("10.00");
    // A payment covering the whole invoice leaves nothing to write off, and a write-off needs exactly one invoice.
    await expect(registerPayment(boss, { kind: "in", partyId: cust, amount: "10", date: `${Y}-05-11`, journalId: bank, outletId: hq, allocations: [{ invoiceId: inv.id, amount: "10" }], writeOffAccountId: a["5700"] })).rejects.toThrow(/Nothing is left/);
    await expect(registerPayment(boss, { kind: "in", partyId: cust, amount: "5", date: `${Y}-05-11`, journalId: bank, outletId: hq, writeOffAccountId: a["5700"] })).rejects.toThrow(/one invoice/);
  });

  it("a supplier's bill: what they let go is booked to the account as income", async () => {
    const bill = await postInvoice(boss, (await saveInvoice(boss, { kind: "in_bill", outletId: hq, partyId: supp, invoiceDate: `${Y}-05-02`, lines: [{ description: "Paper", accountId: a["5900"], qty: "1", unitPrice: "500", taxRate: "0" }] })).id);
    await registerPayment(boss, { kind: "out", partyId: supp, amount: "495", date: `${Y}-05-12`, journalId: bank, outletId: hq, allocations: [{ invoiceId: bill.id, amount: "495" }], writeOffAccountId: a["4900"] });
    const wo = (await getInvoice(boss, bill.id)).allocations.find((x) => x.other_kind === "writeoff")!;
    const entry = await getMove(boss, wo.other_id);
    expect(entry.lines.find((l) => l.account_id === a["2000"])).toMatchObject({ debit: "5.00" });
    expect(entry.lines.find((l) => l.account_id === a["4900"])).toMatchObject({ credit: "5.00" });
  });
});

describe("tags on each invoice line", () => {
  it("a line's split wins over its tag, the document's split and tag, and the product's model; credit notes copy it", async () => {
    await expect(saveProductModel(clerk, { dimensionId: bl, productId: rentProduct, distribution: [{ valueId: cld, share: "100" }] })).rejects.toBeInstanceOf(ForbiddenError);
    await saveProductModel(boss, { dimensionId: bl, productId: rentProduct, distribution: [{ valueId: cld, share: "100" }] });
    await expect(saveProductModel(boss, { dimensionId: bl, productId: rentProduct, distribution: [{ valueId: trd, share: "100" }] })).rejects.toThrow(/already an active model/);
    // An account model on Other income that the product model must beat.
    await saveAnalyticModel(boss, { dimensionId: bl, accountId: a["4900"], distribution: [{ valueId: trd, share: "100" }] });

    const draft = await invoice([
      { description: "Split line", accountId: a["4000"], qty: "1", unitPrice: "100", taxRate: "0", tags: { [bl]: trd }, split: { [bl]: [{ valueId: trd, share: "70" }, { valueId: cld, share: "30" }] } },
      { description: "Own tag", accountId: a["4100"], qty: "1", unitPrice: "100", taxRate: "0", tags: { [bl]: trd } },
      { productId: rentProduct, accountId: a["4900"], qty: "1", unitPrice: "100", taxRate: "0" },
    ]);
    await expect(invoice([{ description: "Bad", accountId: a["4000"], qty: "1", unitPrice: "1", taxRate: "0", split: { [bl]: [{ valueId: trd, share: "60" }] } }])).rejects.toThrow(/add up to 100/);
    const saved = await getInvoice(boss, draft.id);
    expect(saved.lines[0]!.tags).toEqual({}); // the split replaces the line's tag in that category
    const posted = await postInvoice(boss, draft.id);
    expect(await tagsOf(posted.move_id!, "4000")).toEqual(["Cold storage 30", "Trading 70"]);
    expect(await tagsOf(posted.move_id!, "4100")).toEqual(["Trading 100"]);
    expect(await tagsOf(posted.move_id!, "4900")).toEqual(["Cold storage 100"]); // product model before account model

    // A document split applies to lines with no tag of their own; a line split still wins.
    const doc = await postInvoice(boss, (await invoice([
      { description: "Plain", accountId: a["4200"], qty: "1", unitPrice: "100", taxRate: "0" },
      { description: "Own split", accountId: a["4300"], qty: "1", unitPrice: "100", taxRate: "0", split: { [bl]: [{ valueId: trd, share: "50" }, { valueId: cld, share: "50" }] } },
    ], { split: { [bl]: [{ valueId: trd, share: "90" }, { valueId: cld, share: "10" }] } })).id);
    expect(await tagsOf(doc.move_id!, "4200")).toEqual(["Cold storage 10", "Trading 90"]);
    expect(await tagsOf(doc.move_id!, "4300")).toEqual(["Cold storage 50", "Trading 50"]);

    const cn = await draftCreditNote(boss, posted.id, { reason: "Wrong price", date: `${Y}-05-20` });
    expect((await getInvoice(boss, cn.id)).lines[0]!.split).toEqual({ [bl]: [{ valueId: trd, share: "70" }, { valueId: cld, share: "30" }] });
  });
});

describe("cash rounding rules", () => {
  it("rounds up or down as set, and an invoice can keep its exact total", async () => {
    await setCashRounding(boss, "1", "up");
    const up = await invoice([{ description: "x", accountId: a["4000"], qty: "1", unitPrice: "100.20", taxRate: "0" }]);
    expect(up.total).toBe("101.00");
    await setCashRounding(boss, "1", "down");
    const down = await invoice([{ description: "x", accountId: a["4000"], qty: "1", unitPrice: "100.80", taxRate: "0" }]);
    expect(down.total).toBe("100.00");
    const exact = await invoice([{ description: "x", accountId: a["4000"], qty: "1", unitPrice: "100.80", taxRate: "0" }], { noRounding: true });
    expect([exact.total, exact.rounding]).toEqual(["100.80", "0.00"]);
    await expect(setCashRounding(boss, "1", "sideways" as never)).rejects.toThrow();

    // The VAT challan shows the rounding and what is payable after it.
    await saveCompany(boss, { legalName: "Seventh Ltd", bin: "000000000-0101", address: "Dhaka" } as never).catch(() => undefined);
    const posted = await postInvoice(boss, down.id);
    const m = await mushak63(boss, posted.id);
    expect([m.totals.total, m.rounding, m.payable]).toEqual(["100.80", "-0.80", "100.00"]);
    await setCashRounding(boss, "");
  });
});

describe("amended VAT returns", () => {
  it("books VAT posted into a filed period after filing, only for the latest return", async () => {
    const vatOut = a["2100"]!;
    const sale = (date: string, vat: string) =>
      saveDraftMove(boss, { journalId: gen, outletId: hq, date, narration: "Cash sale", lines: [{ accountId: a["1000"]!, debit: String(100 + Number(vat)) }, { accountId: a["4000"]!, credit: "100.00" }, { accountId: vatOut, credit: vat }] }).then((d) => postMove(boss, d.id));
    // Everything earlier in the year is filed first, so the amendment below is about this period alone.
    await sale(`${Y}-06-10`, "6.00");
    const first = await fileTaxReturn(boss, { from: `${Y}-01-01`, to: `${Y}-06-30` });
    expect(first.id).toBeTruthy();
    await sale(`${Y}-07-10`, "15.00");
    const filed = await fileTaxReturn(boss, { from: `${Y}-07-01`, to: `${Y}-07-31` });
    expect(filed.net).toBe("15.00");
    expect((await taxAmendmentPreview(boss, filed.id)).net).toBe("0.00");
    await expect(amendTaxReturn(boss, filed.id)).rejects.toThrow(/Nothing changed/);

    await sale(`${Y}-07-20`, "4.50"); // booked late into July
    await expect(amendTaxReturn(clerk, filed.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(amendTaxReturn(boss, first.id)).rejects.toThrow(/Only the latest return/);
    const am = await amendTaxReturn(boss, filed.id);
    expect(am.net).toBe("4.50");
    const list = await listTaxReturns(boss);
    expect(list.filter((r) => r.period_to === `${Y}-07-31`).map((r) => [r.net, r.amends_id === filed.id])).toEqual([["4.50", true], ["15.00", false]]);
    expect((await taxAmendmentPreview(boss, filed.id)).net).toBe("0.00");
  });
});

describe("contact addresses", () => {
  it("keeps delivery addresses on the contact for invoices to pick", async () => {
    await expect(saveAddress(reader, { partyId: cust, label: "Depot", addressLine: "1 Port Road" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveAddress(boss, { partyId: cust, label: "", addressLine: "1 Port Road" })).rejects.toThrow(/Give the address a name/);
    const depot = await saveAddress(boss, { partyId: cust, label: "Depot", addressLine: "1 Port Road", city: "Chattogram" });
    await saveAddress(boss, { partyId: cust, kind: "invoice", label: "Head office", addressLine: "2 Motijheel" });
    expect((await addressesByParty(boss))[cust]).toEqual([{ id: depot.id, text: "Depot, 1 Port Road, Chattogram" }]);
    await setAddressActive(boss, depot.id, false);
    expect((await addressesByParty(boss))[cust]).toBeUndefined();
    expect((await listAddresses(reader, cust, true)).map((x) => [x.label, x.is_active])).toEqual([["Depot", false], ["Head office", true]]);
  });
});
