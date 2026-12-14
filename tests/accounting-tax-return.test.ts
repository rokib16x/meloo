import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fileTaxReturn, listTaxReturns, taxReturnPreview } from "../modules/accounting/tax_return";
import { cashFlow } from "../modules/accounting/extras";
import { getLockDate, listAccounts, listJournals, postMove, saveDraftMove, trialBalance } from "../modules/accounting/service";
import { createParty } from "../modules/contacts/service";
import { postInvoice, saveInvoice } from "../modules/billing/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, clerk: Ctx;
let hq: string, gen: string, cash: string;
const Y = String(new Date().getUTCFullYear() - 1);
const bal = async (code: string, to: string) => (await trialBalance(boss, { to })).rows.find((r) => r.code === code)?.balance ?? "0.00";

beforeAll(async () => {
  await freshDb();
  t = await newTenant("taxreturn");
  await installModules(t, catalogue, ["accounting", "billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Billing Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  clerk = await newUser(t, "clerk");
  await setUserRoles(boss, clerk.userId, [roles.find((r) => r.name === "Accountant")!.id]);
  hq = await withTenant(t, rootOutletId);
  gen = (await listJournals(boss)).find((j) => j.code === "GEN")!.id;
  cash = (await listAccounts(boss)).find((a) => a.subtype === "cash")!.id;
});
afterAll(closePools);

describe("VAT returns", () => {
  it("closes the VAT accounts into the settlement account, VAT from journal entries included", async () => {
    const buyer = (await createParty(boss, { name: "Tax Buyer", isCustomer: true })).id;
    const seller = (await createParty(boss, { name: "Tax Seller", isSupplier: true })).id;
    const doc = (kind: "out_invoice" | "in_bill", party: string, price: string) =>
      saveInvoice(boss, { kind, outletId: hq, partyId: party, invoiceDate: `${Y}-03-10`, lines: [{ description: "Goods", qty: "1", unitPrice: price, taxRate: "15" }] }).then((d) => postInvoice(boss, d.id));
    await doc("out_invoice", buyer, "1000"); // 150 VAT charged
    await doc("in_bill", seller, "200"); // 30 VAT paid
    // VAT that never went through an invoice: a cash sale booked by hand.
    const vatOut = (await listAccounts(boss)).find((a) => a.code === "2100")!.id;
    const income = (await listAccounts(boss)).find((a) => a.code === "4000")!.id;
    const d = await saveDraftMove(boss, { journalId: gen, outletId: hq, date: `${Y}-03-20`, narration: "Cash sale", lines: [{ accountId: cash, debit: "115.00" }, { accountId: income, credit: "100.00" }, { accountId: vatOut, credit: "15.00" }] });
    await postMove(boss, d.id);

    await expect(taxReturnPreview(clerk, { from: `${Y}-03-01`, to: `${Y}-03-31` })).rejects.toBeInstanceOf(ForbiddenError);
    const pv = await taxReturnPreview(boss, { from: `${Y}-03-01`, to: `${Y}-03-31` });
    expect(pv.output.total).toBe("165.00");
    expect(pv.input.total).toBe("30.00");
    expect(pv.net).toBe("135.00");
    expect(pv.output.sources).toContainEqual({ source: "entry", amount: "15.00" }); // the hand-booked sale, shown apart

    const flowBefore = await cashFlow(boss, { from: `${Y}-03-01`, to: `${Y}-03-31` });
    const r = await fileTaxReturn(boss, { from: `${Y}-03-01`, to: `${Y}-03-31`, lock: true });
    expect(await cashFlow(boss, { from: `${Y}-03-01`, to: `${Y}-03-31` })).toEqual(flowBefore); // no money moved
    expect(r.net).toBe("135.00");
    expect(await bal("2100", `${Y}-03-31`)).toBe("0.00");
    expect(await bal("1300", `${Y}-03-31`)).toBe("0.00");
    expect(await bal("2120", `${Y}-03-31`)).toBe("-135.00"); // a credit: owed to the tax office
    expect(await getLockDate(boss)).toBe(`${Y}-03-31`);
    expect((await listTaxReturns(boss))[0]).toMatchObject({ period_to: `${Y}-03-31`, output_vat: "165.00", input_vat: "30.00", net: "135.00" });

    // Periods follow each other; a closed period can't be filed again.
    await expect(fileTaxReturn(boss, { from: `${Y}-03-15`, to: `${Y}-04-30` })).rejects.toThrow(/already covers/);
    await expect(fileTaxReturn(boss, { from: `${Y}-04-01`, to: `${Y}-04-30` })).rejects.toThrow(/no VAT to close/);
  });

  it("carries a reclaim when more VAT was paid than charged", async () => {
    const seller = (await createParty(boss, { name: "Big Supplier", isSupplier: true })).id;
    const d = await saveInvoice(boss, { kind: "in_bill", outletId: hq, partyId: seller, invoiceDate: `${Y}-05-05`, lines: [{ description: "Machine", qty: "1", unitPrice: "1000", taxRate: "15" }] });
    await postInvoice(boss, d.id);
    const r = await fileTaxReturn(boss, { from: `${Y}-04-01`, to: `${Y}-05-31` });
    expect(r.net).toBe("-150.00");
    expect(await bal("1300", `${Y}-05-31`)).toBe("0.00");
    expect(await bal("2120", `${Y}-05-31`)).toBe("15.00"); // -135 owed + 150 reclaimable
  });
});
