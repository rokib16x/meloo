import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { overdueCustomers, postInvoice, saveInvoice, sendFollowup } from "../modules/billing/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, hq: string, late: string, noMail: string, fine: string;
let boss: Ctx, reader: Ctx;

const invoice = async (party: string, date: string, termsDays: number, amount: string) => {
  const inv = await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: party, invoiceDate: date, termsDays, lines: [{ description: "Service", qty: "1", unitPrice: amount, taxRate: "0" }] });
  return postInvoice(boss, inv.id);
};

beforeAll(async () => {
  await freshDb();
  t = await newTenant("follow");
  await installModules(t, catalogue, ["billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Billing Manager", "Chief Accountant", "Contacts Manager", "Products Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  reader = await newUser(t, "rae");
  await setUserRoles(boss, reader.userId, [roles.find((r) => r.name === "Invoicing Reader")!.id]);
  hq = await withTenant(t, rootOutletId);
  late = (await createParty(boss, { name: "Late Ltd", email: "late@example.test", isCustomer: true })).id;
  noMail = (await createParty(boss, { name: "No Mail", isCustomer: true })).id;
  fine = (await createParty(boss, { name: "On Time", email: "ok@example.test", isCustomer: true })).id;
  const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  await invoice(late, day(60), 10, "300.00"); // 50 days late
  await invoice(late, day(20), 10, "100.00");
  await invoice(noMail, day(30), 0, "50.00");
  await invoice(fine, day(5), 30, "70.00"); // not due yet
});
afterAll(closePools);

describe("follow-ups", () => {
  it("lists only customers with overdue invoices, worst first, with a level by the oldest", async () => {
    const rows = await overdueCustomers(reader);
    expect(rows.map((r) => [r.party_name, r.overdue, r.level])).toEqual([["Late Ltd", "400.00", 3], ["No Mail", "50.00", 2]]);
  });

  it("queues one reminder, refuses a second within the week, and needs an email address", async () => {
    await sendFollowup(boss, late);
    const mail = (await withTenant(t, (tx) => tx.query("SELECT to_email, subject, body FROM outbox"))).rows;
    expect(mail).toHaveLength(1);
    expect(mail[0].to_email).toBe("late@example.test");
    expect(mail[0].subject).toMatch(/Final reminder/);
    expect(mail[0].body).toContain("Total overdue: 400.00");
    await expect(sendFollowup(boss, late)).rejects.toThrow(/in the last 7 days/);
    await expect(sendFollowup(boss, noMail)).rejects.toThrow(/no email/);
    await expect(sendFollowup(boss, fine)).rejects.toThrow(/Nothing is overdue/);
    await expect(sendFollowup(reader, noMail)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
