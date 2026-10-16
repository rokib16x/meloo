import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAccounts, trialBalance, type Account } from "../modules/accounting/service";
import { importStatement, listStatementLines, reconSummary } from "../modules/accounting/bank";
import { applyBankRules, bookStatementLine, bookWithRule, deleteBankRule, listBankRules, saveBankRule, setBankRuleActive, suggestedRule } from "../modules/accounting/bankrules";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, reader: Ctx;
let bank: Account, charges: Account, interest: Account, sales: Account;
const bal = async (code: string) => (await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? "0.00";
const lineOf = async (desc: string) => (await listStatementLines(boss, bank.id, "open")).find((l) => l.description.includes(desc))!;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("brules");
  await installModules(t, catalogue, ["accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant"].map((n) => roles.find((r) => r.name === n)!.id));
  reader = await newUser(t, "rae");
  await setUserRoles(boss, reader.userId, [roles.find((r) => r.name === "Accounting Reader")!.id]);
  const a = await listAccounts(boss);
  bank = a.find((x) => x.subtype === "bank")!;
  charges = a.find((x) => x.code === "5700")!;
  interest = a.find((x) => x.code === "4900")!;
  sales = a.find((x) => x.code === "4000")!;
  await importStatement(boss, bank.id, [
    "date,description,amount,reference",
    "2026-03-01,SERVICE CHARGE March,-25.50,",
    "2026-03-02,Interest earned,12.34,INT",
    "2026-03-03,Salary run,-5000.00,PAY1",
    "2026-03-04,Service charge card fee,-8.00,",
    "2026-03-05,Mystery deposit,300.00,",
  ].join("\n"));
});
afterAll(closePools);

describe("bank rules", () => {
  it("are defined with something to look for and a real account to book to", async () => {
    await expect(saveBankRule(boss, { name: "Empty", accountId: charges.id })).rejects.toThrow("text to look for");
    await expect(saveBankRule(boss, { name: "Bank", contains: "x", accountId: bank.id })).rejects.toThrow("not to a bank account");
    await expect(saveBankRule(boss, { name: "Range", amountMin: "50", amountMax: "10", accountId: charges.id })).rejects.toBeInstanceOf(UserError);
    await saveBankRule(boss, { name: "Bank charges", seq: 10, direction: "out", contains: "service charge", amountMax: "100", accountId: charges.id, label: "Bank charge", isAuto: true });
    await saveBankRule(boss, { name: "Interest", seq: 20, direction: "in", contains: "interest", accountId: interest.id, isAuto: false });
    await expect(saveBankRule(boss, { name: "Interest", contains: "z", accountId: interest.id })).rejects.toThrow("already exists");
    await expect(saveBankRule(reader, { name: "Nope", contains: "z", accountId: interest.id })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listBankRules(boss)).map((r) => [r.name, r.is_auto])).toEqual([["Bank charges", true], ["Interest", false]]);
  });

  it("suggest the first rule that fits a line, ignoring capitals, direction and size", async () => {
    expect((await suggestedRule(boss, (await lineOf("SERVICE CHARGE")).id))?.name).toBe("Bank charges");
    expect((await suggestedRule(boss, (await lineOf("Interest")).id))?.name).toBe("Interest");
    expect(await suggestedRule(boss, (await lineOf("Mystery")).id)).toBeNull();
    expect(await suggestedRule(boss, (await lineOf("Salary")).id)).toBeNull();
  });

  it("book the automatic ones: a balanced entry, matched to the line, and nothing else touched", async () => {
    const before = { bank: await bal("1010"), fees: await bal("5700") };
    const n = await applyBankRules(boss, bank.id);
    expect(n).toBe(2); // the March charge and the card fee; the interest rule is only a suggestion
    expect(Number(await bal("5700")) - Number(before.fees)).toBeCloseTo(33.5, 2);
    expect(Number(await bal("1010")) - Number(before.bank)).toBeCloseTo(-33.5, 2);
    const open = await listStatementLines(boss, bank.id, "open");
    expect(open.map((l) => l.description).sort()).toEqual(["Interest earned", "Mystery deposit", "Salary run"]);
    const matched = await listStatementLines(boss, bank.id, "matched");
    expect(matched).toHaveLength(2);
    expect(await applyBankRules(boss, bank.id)).toBe(0); // nothing more to do
  });

  it("book a suggested rule on request, only while it still fits", async () => {
    const line = await lineOf("Interest");
    const s = (await suggestedRule(boss, line.id))!;
    await expect(bookWithRule(boss, line.id, "00000000-0000-4000-8000-000000000000")).rejects.toThrow("doesn't fit");
    await bookWithRule(boss, line.id, s.id);
    expect(await bal("4900")).toBe("-12.34");
    await expect(bookWithRule(boss, line.id, s.id)).rejects.toThrow("already matched");
  });

  it("let a person book any line to an account by hand", async () => {
    const line = await lineOf("Mystery");
    await expect(bookStatementLine(boss, line.id, { accountId: bank.id })).rejects.toThrow("not to a bank account");
    await expect(bookStatementLine(reader, line.id, { accountId: sales.id })).rejects.toBeInstanceOf(ForbiddenError);
    await bookStatementLine(boss, line.id, { accountId: sales.id, label: "Cash sale" });
    expect(await bal("4000")).toBe("-300.00");
    const sum = await reconSummary(boss, bank.id);
    expect(sum.open_lines).toBe(1); // the salary run
  });

  it("can be switched off and deleted", async () => {
    const rule = (await listBankRules(boss)).find((r) => r.name === "Bank charges")!;
    await setBankRuleActive(boss, rule.id, false);
    expect((await listBankRules(boss, false)).map((r) => r.name)).toEqual(["Interest"]);
    await deleteBankRule(boss, rule.id);
    expect((await listBankRules(boss)).map((r) => r.name)).toEqual(["Interest"]);
  });
});
