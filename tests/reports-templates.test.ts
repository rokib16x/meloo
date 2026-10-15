import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { buildReport, mySubscriptions, sendDueReports, subscribe, unsubscribe } from "../modules/base/reports";
import { postInvoice, saveInvoice, sendFollowup } from "../modules/billing/service";
import { setReorderPoint } from "../modules/inventory/service";
import { inviteUser, listRoles, setUserRoles } from "../src/platform/identity/admin";
import { MAIL_TEMPLATES, listTemplateTexts, resetTemplate, saveTemplate } from "../src/platform/mail/templates";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, hq: string;
let boss: Ctx, nobody: Ctx;
const mails = async () => (await withTenant(t, (tx) => tx.query("SELECT to_email, subject, body FROM outbox ORDER BY created_at"))).rows;

beforeAll(async () => {
  await freshDb();
  process.env.MELOO_BASE_URL = "https://erp.example.test";
  t = await newTenant("rep");
  await installModules(t, catalogue, ["billing", "inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Billing Manager", "Chief Accountant", "Contacts Manager", "Products Manager", "Inventory Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  nobody = await newUser(t, "nobody");
  hq = await withTenant(t, rootOutletId);
  const cust = (await createParty(boss, { name: "Slow Payer", email: "slow@example.test", isCustomer: true })).id;
  const day = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
  await postInvoice(boss, (await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: day, lines: [{ description: "Work", qty: "1", unitPrice: "250", taxRate: "0" }] })).id);
  const unit = (await listUnits(boss)).units[0]!.id;
  const p = await createProduct(boss, { sku: "LOW", name: "Low item", uomId: unit });
  await setReorderPoint(boss, { productId: p.id, minQty: "5", reorderQty: "20" });
});
afterAll(closePools);

describe("emailed reports", () => {
  it("sends each report to its subscriber, once per period, built from what they may see", async () => {
    await subscribe(boss, { report: "overdue", frequency: "daily" });
    await subscribe(boss, { report: "low_stock", frequency: "weekly" });
    await subscribe(boss, { report: "sales", frequency: "daily" });
    expect((await mySubscriptions(boss)).map((s) => s.report)).toEqual(["low_stock", "overdue", "sales"]);
    const now = new Date();
    expect(await sendDueReports(t, now)).toBe(3);
    const m = await mails();
    expect(m.find((x) => /Overdue/.test(x.subject))!.body).toContain("Slow Payer: 250.00 overdue");
    expect(m.find((x) => /Low stock/.test(x.subject))!.body).toContain("Low item (LOW): 0 on hand, minimum 5, order 20");
    expect(m.find((x) => /Sales summary/.test(x.subject))!.body).toContain("Invoices: 1 for 250.00");
    expect(await sendDueReports(t, now)).toBe(0);
    expect(await sendDueReports(t, new Date(now.getTime() + 24 * 3600 * 1000))).toBe(2); // the two daily ones; the weekly one waits
    await unsubscribe(boss, "sales");
    expect((await mySubscriptions(boss)).map((s) => s.report)).toEqual(["low_stock", "overdue"]);
  });

  it("shows a person nothing they are not allowed to see, and won't subscribe to a missing app", async () => {
    expect(await buildReport(nobody, "overdue", new Date().toISOString())).toBeNull();
    await expect(subscribe(boss, { report: "sales", frequency: "weekly" })).resolves.toBeUndefined(); // billing is installed
    await expect(subscribe(nobody, { report: "bogus", frequency: "daily" })).rejects.toThrow();
  });
});

describe("mail templates", () => {
  it("lets a company change the wording, keeps the link, and can go back to the default", async () => {
    await saveTemplate(boss, "followup", { subject: "Payment overdue: {name}", body: "Dear {name}, you owe {total}.\n{invoices}\n" });
    await sendFollowup(boss, (await withTenant(t, (tx) => tx.query("SELECT id FROM party WHERE name = 'Slow Payer'"))).rows[0].id);
    const sent = (await mails()).find((x) => x.to_email === "slow@example.test")!;
    expect(sent.subject).toBe("Payment overdue: Slow Payer");
    expect(sent.body).toContain("Dear Slow Payer, you owe 250.00.");
    await expect(saveTemplate(boss, "invite", { subject: "Hi", body: "Welcome {name}" })).rejects.toThrow(/must contain \{link\}/);
    await expect(saveTemplate(boss, "invite", { subject: "Hi", body: "Welcome {nope} {link}" })).rejects.toThrow(/aren't available/);
    await saveTemplate(boss, "invite", { subject: "Welcome aboard", body: "Hi {name}, start here: {link}" });
    await inviteUser(boss, { email: "newbie@example.test", name: "Newbie", roleIds: [] });
    const inv = (await mails()).find((x) => x.to_email === "newbie@example.test")!;
    expect(inv.subject).toBe("Welcome aboard");
    expect(inv.body).toMatch(/^Hi Newbie, start here: https:\/\/erp\.example\.test\/login\/reset\?token=/);
    await resetTemplate(boss, "invite");
    expect((await listTemplateTexts(boss)).find((x) => x.key === "invite")).toMatchObject({ custom: false, subject: MAIL_TEMPLATES.invite!.subject });
    await expect(saveTemplate(nobody, "invite", { subject: "x", body: "{link}" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
