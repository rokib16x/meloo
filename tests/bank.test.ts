import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAccounts, listJournals, postMove, saveDraftMove, type Account } from "../modules/accounting/service";
import { autoMatch, candidatesFor, importStatement, listStatementLines, matchLine, reconSummary, unmatchLine } from "../modules/accounting/bank";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, reader: Ctx;
let bank: Account, income: Account, hq: string, jr: string;

const book = async (date: string, debit: string, credit: string) => {
  const m = await saveDraftMove(boss, { journalId: jr, outletId: hq, date, lines: [{ accountId: bank.id, debit, credit }, { accountId: income.id, debit: credit, credit: debit }] });
  return postMove(boss, m.id);
};

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("bank");
  await installModules(t, catalogue, ["accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant"].map((n) => roles.find((r) => r.name === n)!.id));
  reader = await newUser(t, "rae");
  await setUserRoles(boss, reader.userId, [roles.find((r) => r.name === "Accounting Reader")!.id]);
  hq = await withTenant(t, rootOutletId);
  const accounts = await listAccounts(boss);
  bank = accounts.find((a) => a.subtype === "bank")!;
  income = accounts.find((a) => a.type === "income")!;
  jr = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
});
afterAll(closePools);

describe("bank reconciliation", () => {
  it("imports a statement once, and rejects bad lines by number", async () => {
    const csv = "date,description,amount,reference\n2026-03-01,Customer A,1000.00,CHQ1\n2026-03-02,Bank fee,-25.50,\n2026-03-02,Bank fee,-25.50,\nbad,x,1,\n2026-03-05,Zero,0,\n";
    const r = await importStatement(boss, bank.id, csv);
    expect(r.created).toBe(3); // the two identical fees are both real
    expect(r.errors).toHaveLength(2);
    expect((await importStatement(boss, bank.id, csv)).created).toBe(0); // same file again adds nothing
    await expect(importStatement(boss, income.id, csv)).rejects.toThrow(/bank/);
  });

  it("matches only an exact, posted, unmatched entry, and the obvious ones automatically", async () => {
    const e1 = await book("2026-03-01", "1000.00", "0.00");
    await book("2026-03-02", "0.00", "25.50"); // only one of the two identical fees is booked
    const open = await listStatementLines(boss, bank.id, "open");
    const first = open.find((l) => l.amount === "1000.00")!;
    expect((await candidatesFor(boss, first.id)).map((c) => c.number)).toEqual([e1.number]);
    const fee = open.filter((l) => l.amount === "-25.50");
    // an amount that doesn't exist in the books can't be forced
    await expect(matchLine(boss, first.id, (await candidatesFor(boss, fee[0]!.id))[0]!.line_id)).rejects.toThrow(/doesn't match/);
    expect(await autoMatch(boss, bank.id)).toBe(2);
    const sum = await reconSummary(boss, bank.id);
    expect(sum.unmatched_book).toBe("0.00");
    expect(sum.unmatched_statement).toBe("-25.50"); // the second fee, not yet booked
    expect(sum.open_lines).toBe(1);
    // a ledger line is matched once only
    const matched = await listStatementLines(boss, bank.id, "matched");
    expect(matched).toHaveLength(2);
    await unmatchLine(boss, matched[0]!.id);
    expect((await reconSummary(boss, bank.id)).open_lines).toBe(2);
  });

  it("a reader can look but not import or match", async () => {
    expect((await reconSummary(reader, bank.id)).open_lines).toBeGreaterThanOrEqual(0);
    await expect(importStatement(reader, bank.id, "date,description,amount\n2026-03-09,x,5\n")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(autoMatch(reader, bank.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
