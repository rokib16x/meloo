import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { executiveSummary, journalItems } from "../modules/accounting/review";
import { listAccounts, listJournals, postMove, saveDraftMove, type Account, type Journal } from "../modules/accounting/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, nobody: Ctx, hq: string, cust: string;
let acc: Record<string, Account>, jr: Record<string, Journal>;
const today = new Date().toISOString().slice(0, 10);
const line = (account: string, debit: string, credit: string, extra: Record<string, unknown> = {}) => ({ accountId: acc[account]!.id, debit, credit, ...extra });
const post = async (lines: ReturnType<typeof line>[], extra: Record<string, unknown> = {}) => postMove(boss, (await saveDraftMove(boss, { journalId: jr.GEN!.id, outletId: hq, date: today, lines, ...extra })).id);

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("accrev");
  await installModules(t, catalogue, ["accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  nobody = await newUser(t, "nobody");
  hq = await withTenant(t, rootOutletId);
  acc = Object.fromEntries((await listAccounts(boss)).map((a) => [a.code, a]));
  jr = Object.fromEntries((await listJournals(boss)).map((j) => [j.code, j]));
  cust = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
});
afterAll(closePools);

describe("journal items and the executive summary", () => {
  it("list posted lines with filters and the totals of the whole selection", async () => {
    expect((await journalItems(boss)).rows).toEqual([]);
    await post([line("1000", "100", "0"), line("4000", "0", "100")], { ref: "Cash sale" });
    await post([line("1100", "250", "0", { partyId: cust }), line("4000", "0", "250")]);
    await post([line("5000", "40", "0"), line("1000", "0", "40")]);
    const all = await journalItems(boss);
    expect(all).toMatchObject({ total: 6, debit: "390.00", credit: "390.00" });
    expect((await journalItems(boss, { q: "star" })).rows.map((r) => [r.account_code, r.debit])).toEqual([["1100", "250.00"]]);
    expect((await journalItems(boss, { accountId: acc["4000"]!.id })).credit).toBe("350.00");
    expect((await journalItems(boss, { from: "2999-01-01" })).total).toBe(0);
    expect((await journalItems(boss, { pageSize: 2, page: 2 })).rows).toHaveLength(2);
  });

  it("sums cash, receivables, income, expense and profit", async () => {
    expect(await executiveSummary(boss)).toEqual({
      cash: "60.00", receivable: "250.00", payable: "0.00",
      month: { income: "350.00", expense: "40.00", profit: "310.00" },
      year: { income: "350.00", expense: "40.00", profit: "310.00" },
    });
  });

  it("refuses people without access", async () => {
    await expect(journalItems(nobody)).rejects.toThrow();
    await expect(executiveSummary(nobody)).rejects.toThrow();
  });
});
