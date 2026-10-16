import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getInvoice } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { billSubscriptionNow, closeSubscription, createSubscription, deleteSubscription, getSubscription, listPlans, listSubscriptions, pauseSubscription, resumeSubscription, runDueSubscriptions, savePlan, startSubscription, subscriptionStats, updateSubscription } from "../modules/subscriptions/service";
import { handle } from "../src/platform/api/http";
import { createApiToken } from "../src/platform/api/tokens";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, reader: Ctx, customer: string, monthly: string, yearly: string;
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
const lines = [{ description: "Hosting", qty: "1", unitPrice: "1000.00", taxRate: "15" }, { description: "Support", qty: "2", unitPrice: "250.00" }];

beforeAll(async () => {
  await freshDb();
  t = await newTenant("subs");
  await installModules(t, catalogue, ["subscriptions"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Subscriptions Manager", "Contacts Manager", "Billing Manager", "Chief Accountant"].map(id));
  reader = await newUser(t, "rita");
  await setUserRoles(boss, reader.userId, [id("Subscriptions Reader")]);
  customer = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
  const plans = await listPlans(boss);
  monthly = plans.find((p) => p.name === "Monthly")!.id;
  yearly = plans.find((p) => p.name === "Yearly")!.id;
});
afterAll(closePools);

describe("subscriptions", () => {
  it("starts with monthly, quarterly and yearly plans", async () => {
    expect((await listPlans(boss)).map((p) => p.name).sort()).toEqual(["Monthly", "Quarterly", "Yearly"]);
  });

  it("is a draft until started, and only drafts can be deleted", async () => {
    const s = await createSubscription(boss, { customerId: customer, planId: monthly, startDate: day(0), lines });
    expect(s).toMatchObject({ state: "draft", number: expect.stringMatching(/^SUB-/) });
    await expect(billSubscriptionNow(boss, s.id)).rejects.toBeInstanceOf(UserError);
    await startSubscription(boss, s.id);
    await expect(deleteSubscription(boss, s.id)).rejects.toThrow(/draft/);
    await closeSubscription(boss, s.id, "test");
  });

  it("rejects a supplier-only contact and an empty line list", async () => {
    const sup = (await createParty(boss, { name: "Only Supplier", isSupplier: true })).id;
    await expect(createSubscription(boss, { customerId: sup, planId: monthly, startDate: day(0), lines })).rejects.toThrow(/customer/);
    await expect(createSubscription(boss, { customerId: customer, planId: monthly, startDate: day(0), lines: [] })).rejects.toBeInstanceOf(UserError);
  });

  it("bills each missed period once and moves the date on", async () => {
    const s = await createSubscription(boss, { customerId: customer, planId: monthly, startDate: day(-70), lines });
    await startSubscription(boss, s.id);
    const r = await runDueSubscriptions(t);
    expect(r.failed).toBe(0);
    expect(r.invoices).toBeGreaterThanOrEqual(3);
    const full = await getSubscription(boss, s.id);
    expect(full.billed.length).toBe(r.invoices);
    expect(new Date(full.next_invoice_date).getTime()).toBeGreaterThan(Date.now());
    const inv = await getInvoice(boss, full.billed[0]!.invoice_id);
    expect(inv).toMatchObject({ status: "draft", kind: "out_invoice", subtotal: "1500.00", tax_total: "150.00", total: "1650.00" });
    // a second run finds nothing due
    expect((await runDueSubscriptions(t)).invoices).toBe(0);
    await closeSubscription(boss, s.id);
  });

  it("posts the invoices by itself when asked", async () => {
    const s = await createSubscription(boss, { customerId: customer, planId: monthly, startDate: day(0), autoPost: true, lines });
    await startSubscription(boss, s.id);
    await runDueSubscriptions(t);
    const full = await getSubscription(boss, s.id);
    expect((await getInvoice(boss, full.billed[0]!.invoice_id)).status).toBe("posted");
    await closeSubscription(boss, s.id);
  });

  it("does not bill a paused subscription, and resuming skips the missed time", async () => {
    const s = await createSubscription(boss, { customerId: customer, planId: monthly, startDate: day(-40), lines });
    await startSubscription(boss, s.id);
    await pauseSubscription(boss, s.id);
    expect((await runDueSubscriptions(t)).invoices).toBe(0);
    await resumeSubscription(boss, s.id);
    expect((await getSubscription(boss, s.id)).next_invoice_date).toBe(day(0));
    await closeSubscription(boss, s.id);
  });

  it("closes itself after the last period before its end date", async () => {
    const s = await createSubscription(boss, { customerId: customer, planId: monthly, startDate: day(-5), endDate: day(10), lines });
    await startSubscription(boss, s.id);
    await runDueSubscriptions(t);
    expect(await getSubscription(boss, s.id)).toMatchObject({ state: "closed", close_reason: "Reached its end date" });
  });

  it("bills now on request, and turns every plan into a monthly amount", async () => {
    const s = await createSubscription(boss, { customerId: customer, planId: yearly, startDate: day(30), lines: [{ description: "Licence", qty: "1", unitPrice: "1200.00" }] });
    await startSubscription(boss, s.id);
    const r = await billSubscriptionNow(boss, s.id);
    expect(r.periodFrom).toBe(day(30));
    const row = (await listSubscriptions(boss, { id: s.id })).rows[0]!;
    expect(row).toMatchObject({ amount: "1200.00", mrr: "100.00", invoices: 1 });
    const stats = await subscriptionStats(boss);
    expect(stats.active).toBe(1);
    expect(stats.mrr).toBe("100.00");
    await closeSubscription(boss, s.id);
    expect((await subscriptionStats(boss)).active).toBe(0);
  });

  it("locks the plan once started, but lines and end date stay editable", async () => {
    const s = await createSubscription(boss, { customerId: customer, planId: monthly, startDate: day(5), lines });
    await startSubscription(boss, s.id);
    await expect(updateSubscription(boss, s.id, { planId: yearly })).rejects.toThrow(/draft/);
    await updateSubscription(boss, s.id, { lines: [{ description: "Only", qty: "1", unitPrice: "10.00" }], endDate: day(400) });
    expect((await getSubscription(boss, s.id)).lines).toHaveLength(1);
    await closeSubscription(boss, s.id);
  });

  it("a read-only person can look but not change", async () => {
    expect((await listSubscriptions(reader)).total).toBeGreaterThan(0);
    await expect(createSubscription(reader, { customerId: customer, planId: monthly, startDate: day(0), lines })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(savePlan(reader, { name: "Nope" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("keeps companies apart", async () => {
    const other = await newTenant("subs2");
    await installModules(other, catalogue, ["subscriptions"]);
    const n = await withTenant(other, async (tx) => (await tx.query("SELECT count(*)::int AS n FROM sub_subscription")).rows[0].n);
    expect(n).toBe(0);
  });
});

describe("subscriptions over the API", () => {
  it("creates, starts and bills one", async () => {
    const W = await createApiToken(boss, "w", "write");
    const call = async (method: string, path: string, body?: unknown) => {
      const [p] = path.split("?");
      const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
      return { status: res.status, json: await res.json() };
    };
    const made = await call("POST", "subscriptions", { customerId: customer, planId: monthly, startDate: day(0), lines });
    expect(made.json).toMatchObject({}); expect(made.status).toBe(201);
    const id = made.json.data.id as string;
    expect((await call("POST", `subscriptions/${id}/start`, {})).status).toBe(200);
    expect((await call("POST", `subscriptions/${id}/bill`, {})).status).toBe(200);
    const got = await call("GET", `subscriptions/${id}`);
    expect(got.json.data).toMatchObject({ state: "active", amount: "1500.00" });
  });
});
