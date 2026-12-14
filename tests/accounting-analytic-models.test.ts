import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeFiscalYear } from "../modules/accounting/extras";
import { analyticReport } from "../modules/accounting/service";
import { listAnalyticModels, saveAnalyticModel, setAnalyticModelActive } from "../modules/accounting/analytic";
import { addDimensionValue, getMove, listAccounts, listDimensions, listJournals, postMove, profitByTag, saveDraftMove } from "../modules/accounting/service";
import { draftCreditNote, postInvoice, saveInvoice } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, clerk: Ctx;
let hq: string, bl: string, trd: string, cld: string, supp: string, other: string;
let a: Record<string, string>;
const Y = String(new Date().getUTCFullYear() - 1);
const tagsOf = async (moveId: string, account: string) =>
  (await getMove(boss, moveId)).lines.filter((l) => l.account_id === a[account]).flatMap((l) => l.tags.map((x) => `${x.value} ${Number(x.share)}`)).sort();

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("anmodels");
  await installModules(t, catalogue, ["billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Billing Manager"].map(id));
  clerk = await newUser(t, "cleo");
  await setUserRoles(boss, clerk.userId, [id("Billing Manager"), id("Contacts Manager")]);
  hq = await withTenant(t, rootOutletId);
  bl = (await listDimensions(boss)).find((d) => d.key === "business_line")!.id;
  trd = (await addDimensionValue(boss, { dimensionKey: "business_line", code: "TRD", name: "Trading" })).id;
  cld = (await addDimensionValue(boss, { dimensionKey: "business_line", code: "CLD", name: "Cold storage" })).id;
  a = Object.fromEntries((await listAccounts(boss)).map((x) => [x.code, x.id]));
  supp = (await createParty(boss, { name: "Frost Imports", isSupplier: true })).id;
  other = (await createParty(boss, { name: "Paper Mill", isSupplier: true })).id;
});
afterAll(closePools);

const bill = (party: string, extra: Record<string, unknown> = {}) =>
  saveInvoice(boss, { kind: "in_bill", outletId: hq, partyId: party, invoiceDate: `${Y}-04-01`, lines: [{ description: "Rent", accountId: a["5500"], qty: "1", unitPrice: "1000", taxRate: "0" }], ...extra });

describe("distribution models", () => {
  it("only accounting managers set them up, and they must add up and match income or expense", async () => {
    await expect(saveAnalyticModel(clerk, { dimensionId: bl, accountId: a["5500"], distribution: [{ valueId: trd, share: "100" }] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveAnalyticModel(boss, { dimensionId: bl, distribution: [{ valueId: trd, share: "100" }] })).rejects.toThrow(/account, a customer or supplier/);
    await expect(saveAnalyticModel(boss, { dimensionId: bl, accountId: a["5500"], distribution: [{ valueId: trd, share: "60" }, { valueId: cld, share: "30" }] })).rejects.toThrow(/add up to 100/);
    await expect(saveAnalyticModel(boss, { dimensionId: bl, accountId: a["1000"], distribution: [{ valueId: trd, share: "100" }] })).rejects.toThrow(/income and expense/);
    await saveAnalyticModel(boss, { dimensionId: bl, accountId: a["5500"], distribution: [{ valueId: trd, share: "60" }, { valueId: cld, share: "40" }] });
    await expect(saveAnalyticModel(boss, { dimensionId: bl, accountId: a["5500"], distribution: [{ valueId: cld, share: "100" }] })).rejects.toThrow(/already an active model/);
    await saveAnalyticModel(boss, { dimensionId: bl, accountId: a["5500"], partyId: supp, distribution: [{ valueId: cld, share: "100" }] });
  });

  it("tag bills and entries that carry no tag of their own, the most specific model first", async () => {
    const general = await postInvoice(boss, (await bill(other)).id);
    expect(await tagsOf(general.move_id!, "5500")).toEqual(["Cold storage 40", "Trading 60"]);
    const frost = await postInvoice(boss, (await bill(supp)).id);
    expect(await tagsOf(frost.move_id!, "5500")).toEqual(["Cold storage 100"]); // account and supplier beats account alone
    expect(await tagsOf(frost.move_id!, "2000")).toEqual([]); // the payable line isn't income or expense
    const own = await postInvoice(boss, (await bill(other, { tags: { [bl]: trd } })).id);
    expect(await tagsOf(own.move_id!, "5500")).toEqual(["Trading 100"]); // a tag chosen by hand wins
    const gen = (await listJournals(boss)).find((j) => j.code === "GEN")!.id;
    const m = await saveDraftMove(boss, { journalId: gen, outletId: hq, date: `${Y}-04-02`, lines: [{ accountId: a["5500"]!, debit: "10" }, { accountId: a["1000"]!, credit: "10" }] });
    await postMove(boss, m.id);
    expect(await tagsOf(m.id, "5500")).toEqual(["Cold storage 40", "Trading 60"]);
  });

  it("an entry naming two partners gets no partner's model; the year-end close is never tagged", async () => {
    const gen = (await listJournals(boss)).find((j) => j.code === "GEN")!.id;
    const m = await saveDraftMove(boss, { journalId: gen, outletId: hq, date: `${Y}-04-03`, lines: [
      { accountId: a["5500"]!, debit: "20" },
      { accountId: a["2000"]!, credit: "10", partyId: supp },
      { accountId: a["2000"]!, credit: "10", partyId: other },
    ] });
    expect(await tagsOf(m.id, "5500")).toEqual(["Cold storage 40", "Trading 60"]); // the account's model, not Frost's
    const cells = () => analyticReport(boss, { dimensionKey: "business_line", rows: "value", cols: "account", from: `${Y}-01-01`, to: `${Y}-12-31` });
    const before = await cells();
    const close = await closeFiscalYear(boss, { yearEnd: `${Y}-12-31` });
    expect((await getMove(boss, close.moveId)).lines.flatMap((l) => l.tags)).toEqual([]);
    expect(await cells()).toEqual(before);
  });

  it("turned off, a model tags nothing new; lines already written keep their tags", async () => {
    const before = (await profitByTag(boss, { dimensionKey: "business_line", from: `${Y}-01-01`, to: `${Y}-12-31` })).map((r) => [r.value, r.expense]);
    for (const m of await listAnalyticModels(boss)) await setAnalyticModelActive(boss, m.id, false);
    const plain = await postInvoice(boss, (await bill(other)).id);
    expect(await tagsOf(plain.move_id!, "5500")).toEqual([]);
    const after = await profitByTag(boss, { dimensionKey: "business_line", from: `${Y}-01-01`, to: `${Y}-12-31` });
    expect(after.filter((r) => r.value !== "Untagged").map((r) => [r.value, r.expense])).toEqual(before.filter(([v]) => v !== "Untagged"));
  });
});

describe("a document split across tags", () => {
  it("shares its lines by the split, unless a line has its own tag; credit notes copy it", async () => {
    await expect(bill(other, { split: { [bl]: [{ valueId: trd, share: "70" }, { valueId: cld, share: "20" }] } })).rejects.toThrow(/add up to 100/);
    const draft = await bill(other, { split: { [bl]: [{ valueId: trd, share: "70" }, { valueId: cld, share: "30" }] }, tags: { [bl]: trd } });
    expect(draft.tags).toEqual({}); // the split takes the category's place
    const posted = await postInvoice(boss, draft.id);
    expect(await tagsOf(posted.move_id!, "5500")).toEqual(["Cold storage 30", "Trading 70"]);
    const cn = await draftCreditNote(boss, posted.id, { date: `${Y}-04-05` });
    expect(cn.split[bl]?.map((x) => x.share)).toEqual(["70", "30"]);
  });
});
