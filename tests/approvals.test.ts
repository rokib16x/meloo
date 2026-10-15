import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApprovalRequired, cancelRequest, createRule, decide, listRequests, listRules, setRuleActive } from "../modules/approvals/service";
import { getInvoice, postInvoice, saveInvoice } from "../modules/billing/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { confirmPurchaseOrder, savePurchaseOrder } from "../modules/purchase/service";
import { confirmSalesOrder, saveSalesOrder } from "../modules/sales/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, plain: string;
let boss: Ctx, buyer: Ctx, approver: Ctx, bystander: Ctx;
let hq: string, supplier: string, customer: string, widget: string;

const po = (c: Ctx, cost: string, qty = "1") => savePurchaseOrder(c, { outletId: hq, supplierId: supplier, lines: [{ productId: widget, qty, unitCost: cost, taxRate: "0" }] });
const status = async (id: string) => (await withTenant(t, (tx) => tx.query("SELECT status FROM purchase_order WHERE id = $1", [id]))).rows[0].status as string;
const requests = async () => (await withTenant(t, (tx) => tx.query("SELECT status, amount::text AS amount FROM approval_request ORDER BY requested_at"))).rows;

beforeAll(async () => {
  await freshDb();
  t = await newTenant("approvals");
  plain = await newTenant("no-approvals");
  await installModules(t, catalogue, ["approvals", "purchase", "sales", "billing", "accounting"]);
  await installModules(plain, catalogue, ["purchase", "contacts", "catalog"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Approvals Manager", "Products Manager", "Contacts Manager", "Purchasing Manager", "Sales Manager", "Billing Manager", "Chief Accountant"].map(id));
  buyer = await newUser(t, "bea");
  approver = await newUser(t, "andy");
  bystander = await newUser(t, "bob");
  await setUserRoles(boss, buyer.userId, [id("Purchasing Manager"), id("Sales Manager"), id("Billing Manager")]);
  await setUserRoles(boss, approver.userId, [id("Chief Accountant")]);
  await setUserRoles(boss, bystander.userId, [id("Contacts Manager")]);
  hq = await withTenant(t, rootOutletId);
  const u = (await listUnits(boss)).units;
  widget = (await createProduct(boss, { sku: "WID", name: "Widget", uomId: u[0]!.id, cost: "10", salePrice: "20" })).id;
  supplier = (await createParty(boss, { name: "Supplier", isSupplier: true })).id;
  customer = (await createParty(boss, { name: "Customer", isCustomer: true })).id;
});
afterAll(closePools);

describe("rules", () => {
  it("only approvals managers set them; checked against real groups", async () => {
    await expect(createRule(buyer, { name: "x", guard: "purchase.order:confirm", minAmount: "1", approverGroup: "accounting.manager" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createRule(boss, { name: "x", guard: "purchase.order:confirm", approverGroup: "nope.group" })).rejects.toThrow("doesn't exist");
    await expect(createRule(boss, { name: "x", guard: "purchase.order:delete", approverGroup: "accounting.manager" })).rejects.toThrow("can't be put behind approval");
    await createRule(boss, { name: "Large purchases", guard: "purchase.order:confirm", minAmount: "10000", approverGroup: "accounting.manager" });
    await expect(createRule(boss, { name: "again", guard: "purchase.order:confirm", minAmount: "10000", approverGroup: "accounting.manager" })).rejects.toThrow("already a rule");
    const r = (await listRules(boss))[0]!;
    expect(r).toMatchObject({ entity: "purchase.order", action: "confirm", min_amount: "10000.00", approver_label: expect.stringContaining("Accounting") });
  });
});

describe("holding an action until approved", () => {
  let big: string;
  it("below the threshold nothing changes", async () => {
    const small = await po(buyer, "500");
    expect((await confirmPurchaseOrder(buyer, small.id)).status).toBe("confirmed");
    expect(await requests()).toEqual([]);
  });

  it("above it the action stops, a request is saved, and asking again doesn't duplicate it", async () => {
    big = (await po(buyer, "20000")).id;
    await expect(confirmPurchaseOrder(buyer, big)).rejects.toBeInstanceOf(ApprovalRequired);
    await expect(confirmPurchaseOrder(buyer, big)).rejects.toThrow(/needs approval from .*Accounting.* A request was sent/);
    expect(await status(big)).toBe("draft");
    expect(await requests()).toEqual([{ status: "pending", amount: "20000.00" }]);
  });

  it("who sees what", async () => {
    expect((await listRequests(buyer)).map((r) => [r.status, r.can_decide])).toEqual([["pending", false]]);
    expect((await listRequests(approver)).map((r) => [r.status, r.can_decide])).toEqual([["pending", true]]);
    expect(await listRequests(bystander)).toEqual([]);
    expect((await listRequests(boss)).length).toBe(1); // approvals managers see every request
  });

  it("the person who asked can't decide; neither can someone outside the group", async () => {
    const id = (await listRequests(approver))[0]!.id;
    await expect(decide(bystander, id, "approve")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(decide(buyer, id, "approve")).rejects.toBeInstanceOf(ForbiddenError); // not in the group either
  });

  it("a rejection needs a reason, and the next attempt says so", async () => {
    const id = (await listRequests(approver))[0]!.id;
    await expect(decide(approver, id, "reject")).rejects.toThrow("Say why");
    await decide(approver, id, "reject", "Get a second quote first");
    await expect(decide(approver, id, "approve")).rejects.toThrow("already rejected");
    await expect(confirmPurchaseOrder(buyer, big)).rejects.toThrow(/turned down before: "Get a second quote first"/);
    expect((await requests()).map((r) => r.status)).toEqual(["rejected", "pending"]);
  });

  it("an approval lets the action through once, then is used up", async () => {
    const pending = (await listRequests(approver)).find((r) => r.status === "pending")!;
    await decide(approver, pending.id, "approve", "OK");
    expect((await confirmPurchaseOrder(buyer, big)).status).toBe("confirmed");
    expect((await requests()).map((r) => r.status)).toEqual(["rejected", "consumed"]);
  });

  it("a bigger amount than was approved needs a new approval", async () => {
    const o = await po(buyer, "15000");
    await expect(confirmPurchaseOrder(buyer, o.id)).rejects.toBeInstanceOf(ApprovalRequired);
    const req = (await listRequests(approver)).find((r) => r.status === "pending")!;
    await decide(approver, req.id, "approve");
    // the buyer sneaks the order up before confirming
    await savePurchaseOrder(buyer, { id: o.id, outletId: hq, supplierId: supplier, lines: [{ productId: widget, qty: "1", unitCost: "90000", taxRate: "0" }] });
    await expect(confirmPurchaseOrder(buyer, o.id)).rejects.toBeInstanceOf(ApprovalRequired);
    expect(await status(o.id)).toBe("draft");
  });

  it("an approval older than a week no longer counts", async () => {
    const o = await po(buyer, "12000");
    await expect(confirmPurchaseOrder(buyer, o.id)).rejects.toBeInstanceOf(ApprovalRequired);
    const req = (await listRequests(approver)).find((r) => r.record_id === o.id)!;
    await decide(approver, req.id, "approve");
    await withTenant(t, (tx) => tx.query("UPDATE approval_request SET decided_at = now() - interval '8 days' WHERE id = $1", [req.id]));
    await expect(confirmPurchaseOrder(buyer, o.id)).rejects.toBeInstanceOf(ApprovalRequired);
  });

  it("the requester can withdraw a pending request, and only their own", async () => {
    const o = await po(buyer, "13000");
    await expect(confirmPurchaseOrder(buyer, o.id)).rejects.toBeInstanceOf(ApprovalRequired);
    const req = (await listRequests(buyer)).find((r) => r.record_id === o.id)!;
    await expect(cancelRequest(approver, req.id)).rejects.toThrow("Only your own");
    await cancelRequest(buyer, req.id);
    expect((await requests()).at(-1)!.status).toBe("cancelled");
  });
});

describe("tiers and self-approval", () => {
  it("the highest threshold that fits decides who approves", async () => {
    await createRule(boss, { name: "Very large", guard: "purchase.order:confirm", minAmount: "100000", approverGroup: "base.apps_admin" });
    const huge = await po(buyer, "150000");
    await expect(confirmPurchaseOrder(buyer, huge.id)).rejects.toThrow(/needs approval from .*Manage apps/);
    const req = (await listRequests(boss)).find((r) => r.record_id === huge.id)!;
    await expect(decide(approver, req.id, "approve")).rejects.toBeInstanceOf(ForbiddenError); // the accountant isn't enough now
    await decide(boss, req.id, "approve");
    expect((await confirmPurchaseOrder(buyer, huge.id)).status).toBe("confirmed");
  });

  it("a rule can allow people to approve their own requests, and can be switched off", async () => {
    const rules = await listRules(boss);
    const small = rules.find((r) => r.min_amount === "10000.00")!;
    await setRuleActive(boss, small.id, false);
    const o = await po(buyer, "11000");
    expect((await confirmPurchaseOrder(buyer, o.id)).status).toBe("confirmed"); // the tier below is off
    await setRuleActive(boss, small.id, true);
    await createRule(boss, { name: "Solo", guard: "sales.order:confirm", minAmount: "0", approverGroup: "sales.manager", allowSelf: true });
    const so = await saveSalesOrder(buyer, { outletId: hq, customerId: customer, lines: [{ productId: widget, qty: "1", unitPrice: "20" }] });
    await expect(confirmSalesOrder(buyer, so.id)).rejects.toBeInstanceOf(ApprovalRequired);
    const req = (await listRequests(buyer)).find((r) => r.record_id === so.id)!;
    expect(req.can_decide).toBe(true);
    await decide(buyer, req.id, "approve");
    expect((await confirmSalesOrder(buyer, so.id)).status).toBe("confirmed");
  });
});

describe("other guarded actions, and companies without the app", () => {
  it("posting an invoice or bill can be guarded", async () => {
    await createRule(boss, { name: "Big bills", guard: "billing.invoice:post", minAmount: "5000", approverGroup: "accounting.manager" });
    const inv = await saveInvoice(buyer, { kind: "in_bill", outletId: hq, partyId: supplier, invoiceDate: new Date().toISOString().slice(0, 10), lines: [{ productId: widget, qty: "1", unitPrice: "9000" }] });
    await expect(postInvoice(buyer, inv.id)).rejects.toThrow(/Bill for Supplier.*needs approval/);
    const req = (await listRequests(approver)).find((r) => r.record_id === inv.id)!;
    await decide(approver, req.id, "approve");
    expect((await postInvoice(buyer, inv.id)).status).toBe("posted");
    expect((await getInvoice(buyer, inv.id)).status).toBe("posted");
  });

  it("a company without Approvals installed is never held up", async () => {
    const owner = await newUser(plain, "pat", "Owner");
    const roles = await listRoles(owner);
    await setUserRoles(owner, owner.userId, ["Owner", "Purchasing Manager", "Contacts Manager", "Products Manager"].map((n) => roles.find((r) => r.name === n)!.id));
    const root = await withTenant(plain, rootOutletId);
    const sup = (await createParty(owner, { name: "S", isSupplier: true })).id;
    const unit = (await listUnits(owner)).units[0]!.id;
    const p = (await createProduct(owner, { sku: "P", name: "P", uomId: unit, cost: "1" })).id;
    const o = await savePurchaseOrder(owner, { outletId: root, supplierId: sup, lines: [{ productId: p, qty: "1", unitCost: "999999", taxRate: "0" }] });
    expect((await confirmPurchaseOrder(owner, o.id)).status).toBe("confirmed");
  });

  it("the other company's requests and rules stay private", async () => {
    expect((await withTenant(plain, (tx) => tx.query("SELECT 1 FROM approval_request"))).rowCount).toBe(0);
  });
});
