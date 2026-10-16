import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cancelDeferral, createDeferral, deferralSchedule, listDeferrals, planSchedule, recogniseDeferrals } from "../modules/accounting/deferrals";
import { listAccounts, trialBalance } from "../modules/accounting/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let t: string, boss: Ctx, acct: Ctx, deferred: string, income: string, prepaid: string, rent: string, cash: string;
const bal = async (code: string) => (await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? "0.00";

beforeAll(async () => {
  await freshDb();
  t = await newTenant("defer");
  await installModules(t, catalogue, ["accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant"].map((n) => roles.find((r) => r.name === n)!.id));
  acct = await newUser(t, "ann");
  await setUserRoles(boss, acct.userId, [roles.find((r) => r.name === "Accountant")!.id]);
  const accounts = await listAccounts(boss);
  const id = (code: string) => accounts.find((a) => a.code === code)!.id;
  deferred = id("2220"); income = id("4000"); prepaid = id("1400"); rent = id("4900"); cash = id("1000");
  void rent;
});
afterAll(closePools);

describe("the schedule", () => {
  it("gives equal monthly shares, the last month taking the rounding", () => {
    const p = planSchedule("1000.00", 3, "2026-01-01");
    expect(p.map((x) => x.amount)).toEqual(["333.33", "333.33", "333.34"]);
    expect(p.map((x) => x.date)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    expect(planSchedule("12000", 12, "2026-11-01").at(-1)).toMatchObject({ amount: "1000.00", date: "2027-10-31", month: "2027-10-01" });
    expect(planSchedule("0.05", 2, "2026-01-01").map((x) => x.amount)).toEqual(["0.02", "0.03"]);
    expect(planSchedule("100.5", 2, "2026-01-01").map((x) => x.amount)).toEqual(["50.25", "50.25"]);
  });
});

describe("deferred revenue", () => {
  it("is recognised month by month once each month has ended, never twice", async () => {
    const d = await createDeferral(boss, { name: "Annual support 2025", kind: "revenue", total: "1200.00", startMonth: "2025-01-15", months: 12, balanceAccountId: deferred, plAccountId: income });
    expect(d.start_month).toMatch(/^2025-01-01/);
    expect(await recogniseDeferrals(t, "2025-03-15")).toBe(2); // January and February ended; March has not
    expect(await recogniseDeferrals(t, "2025-03-15")).toBe(0);
    expect(await bal("4000")).toBe("-200.00"); // income is a credit
    expect(await bal("2220")).toBe("200.00"); // the liability shrinks by the same amount
    const row = (await listDeferrals(boss)).find((x) => x.id === d.id)!;
    expect(row).toMatchObject({ recognised_count: 2, recognised: "200.00", remaining: "1000.00", state: "active" });
    expect((await deferralSchedule(boss, d.id)).filter((l) => l.done).map((l) => l.month)).toEqual(["2025-01-01", "2025-02-01"]);
    expect(await recogniseDeferrals(t, "2026-06-01")).toBe(10); // catches up on everything that is due
    expect((await listDeferrals(boss)).find((x) => x.id === d.id)).toMatchObject({ state: "done", remaining: "0.00" });
    expect(await bal("4000")).toBe("-1200.00");
  });
});

describe("prepaid expenses", () => {
  it("move cost out of the prepaid account, and can be cancelled for what is left", async () => {
    const exp = (await listAccounts(boss)).find((a) => a.type === "expense")!.id;
    const d = await createDeferral(boss, { name: "Insurance", kind: "expense", total: "600.00", startMonth: "2024-01-01", months: 6, balanceAccountId: prepaid, plAccountId: exp });
    await recogniseDeferrals(t, "2024-03-31");
    expect(await bal("1400")).toBe("-300.00");
    await cancelDeferral(boss, d.id);
    expect(await recogniseDeferrals(t, "2030-01-01")).toBe(0);
    expect((await listDeferrals(boss)).find((x) => x.id === d.id)).toMatchObject({ state: "cancelled", recognised: "300.00", remaining: "300.00" });
    await expect(cancelDeferral(boss, d.id)).rejects.toBeInstanceOf(UserError);
  });
});

describe("rules", () => {
  it("need the right kinds of account, a sensible length, and a manager", async () => {
    await expect(createDeferral(boss, { name: "Wrong", kind: "revenue", total: "10", startMonth: "2026-01-01", months: 3, balanceAccountId: cash, plAccountId: income })).rejects.toThrow(/liability/);
    await expect(createDeferral(boss, { name: "Wrong", kind: "expense", total: "10", startMonth: "2026-01-01", months: 3, balanceAccountId: deferred, plAccountId: income })).rejects.toThrow(/asset/);
    await expect(createDeferral(boss, { name: "Short", kind: "revenue", total: "10", startMonth: "2026-01-01", months: 1, balanceAccountId: deferred, plAccountId: income })).rejects.toBeInstanceOf(UserError);
    await expect(createDeferral(acct, { name: "Mine", kind: "revenue", total: "10", startMonth: "2026-01-01", months: 3, balanceAccountId: deferred, plAccountId: income })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listDeferrals(acct)).length).toBeGreaterThan(0);
  });
});
