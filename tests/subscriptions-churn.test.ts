import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import {
  churnByMonth, churnByReason, closeSubscription, createSubscription, deleteCloseReason, getSubscription, listCloseReasons, listPlans, saveCloseReason, startSubscription,
} from "../modules/subscriptions/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, rep: Ctx, customer: string, monthly: string, yearly: string;
const today = new Date().toISOString().slice(0, 10);
const sub = async (c: Ctx, planId: string, amount: string) => {
  const s = await createSubscription(c, { customerId: customer, planId, startDate: today, lines: [{ description: "Hosting", qty: "1", unitPrice: amount }] });
  await startSubscription(c, s.id);
  return s.id;
};

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("churn");
  await installModules(t, catalogue, ["subscriptions"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Subscriptions Manager", "Contacts Manager", "Billing Manager", "Chief Accountant"].map(id));
  rep = await newUser(t, "ron");
  await setUserRoles(boss, rep.userId, [id("Subscriptions Salesperson")]);
  customer = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
  const plans = await listPlans(boss);
  monthly = plans.find((p) => p.name === "Monthly")!.id;
  yearly = plans.find((p) => p.name === "Yearly")!.id;
});
afterAll(closePools);

describe("close reasons", () => {
  it("come with the usual list, are kept by managers, and cannot be deleted once used", async () => {
    const reasons = await listCloseReasons(boss);
    expect(reasons.map((r) => r.name)).toContain("Too expensive");
    await expect(saveCloseReason(rep, { name: "Sneaky" })).rejects.toBeInstanceOf(ForbiddenError);
    await saveCloseReason(boss, { name: "Moved abroad" });
    await expect(saveCloseReason(boss, { name: "Moved abroad" })).rejects.toBeInstanceOf(UserError);
    const abroad = (await listCloseReasons(boss)).find((r) => r.name === "Moved abroad")!;
    const s = await sub(boss, monthly, "100");
    await closeSubscription(boss, s, { reasonId: abroad.id, detail: "Opened a shop in Dubai" });
    expect(await getSubscription(boss, s)).toMatchObject({ state: "closed", close_reason: "Moved abroad: Opened a shop in Dubai", close_reason_id: abroad.id });
    await expect(deleteCloseReason(boss, abroad.id)).rejects.toThrow("still used");
    await saveCloseReason(boss, { id: abroad.id, name: "Moved abroad", isActive: false });
    expect((await listCloseReasons(boss)).map((r) => r.name)).not.toContain("Moved abroad");
    await expect(closeSubscription(boss, await sub(boss, monthly, "50"), { reasonId: abroad.id })).rejects.toThrow("isn't available");
  });

  it("still take free text, as before", async () => {
    const s = await sub(boss, monthly, "10");
    await closeSubscription(boss, s, "test");
    expect(await getSubscription(boss, s)).toMatchObject({ close_reason: "test", close_reason_id: null });
  });
});

describe("churn reports", () => {
  it("add up the monthly revenue lost per reason, with each reason's share", async () => {
    const reasons = Object.fromEntries((await listCloseReasons(boss)).map((r) => [r.name, r.id]));
    await closeSubscription(boss, await sub(boss, monthly, "300"), { reasonId: reasons["Too expensive"] });
    await closeSubscription(boss, await sub(boss, yearly, "1200"), { reasonId: reasons["Too expensive"] }); // 100 a month
    await closeSubscription(boss, await sub(boss, monthly, "100"), { reasonId: reasons["Missing features"] });
    const rows = await churnByReason(boss, { days: 30 });
    const row = (label: string) => rows.find((r) => r.label === label)!;
    expect(row("Too expensive")).toMatchObject({ closed: 2, mrr_lost: "400.00" });
    expect(row("Missing features")).toMatchObject({ closed: 1, mrr_lost: "100.00" });
    expect(Number(row("Too expensive").share_pct) + Number(row("Missing features").share_pct)).toBeLessThanOrEqual(100);
    expect(rows[0]!.label).toBe("Too expensive"); // the biggest loss first
  });

  it("show what started and what closed each month, and the net", async () => {
    const live = await sub(boss, monthly, "500");
    const months = await churnByMonth(boss, { months: 3 });
    expect(months).toHaveLength(3);
    const now = months[0]!;
    expect(now.month).toBe(today.slice(0, 7));
    expect(Number(now.new_mrr)).toBeGreaterThan(Number(now.closed_mrr) - 1);
    expect(Number(now.net_mrr)).toBeCloseTo(Number(now.new_mrr) - Number(now.closed_mrr), 2);
    expect(live).toBeTruthy();
    await expect(churnByMonth(reader(), {})).rejects.toBeDefined();
  });
});

function reader(): Ctx {
  return { tenantId: boss.tenantId, userId: "00000000-0000-0000-0000-000000000000" };
}
