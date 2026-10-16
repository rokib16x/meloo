import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listJournals } from "../modules/accounting/service";
import { postInvoice, registerPayment, saveInvoice } from "../modules/billing/service";
import { customerStatement, sendAllStatements, sendStatement, statementCandidates } from "../modules/billing/statement";
import { createParty } from "../modules/contacts/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, reader: Ctx, hq: string, bank: string, star: string, noMail: string;
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

const invoice = async (party: string, date: string, amount: string, kind: "out_invoice" | "out_refund" = "out_invoice", extra: Record<string, unknown> = {}) =>
  postInvoice(boss, (await saveInvoice(boss, { kind, outletId: hq, partyId: party, invoiceDate: date, termsDays: 10, lines: [{ description: "Service", qty: "1", unitPrice: amount, taxRate: "0" }], ...extra })).id);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("stmt");
  await installModules(t, catalogue, ["billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Billing Manager", "Chief Accountant", "Contacts Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  reader = await newUser(t, "rae");
  await setUserRoles(boss, reader.userId, [roles.find((r) => r.name === "Invoicing Reader")!.id]);
  hq = await withTenant(t, rootOutletId);
  bank = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
  star = (await createParty(boss, { name: "Star Kebab", email: "star@example.test", isCustomer: true })).id;
  noMail = (await createParty(boss, { name: "No Mail", isCustomer: true })).id;
  // Star Kebab: 1000 invoiced 50 days ago, 400 paid 45 days ago, 500 invoiced 20 days ago, a 100 credit note 15 days ago, 250 invoiced 3 days ago.
  const first = await invoice(star, day(-50), "1000");
  await registerPayment(boss, { kind: "in", partyId: star, amount: "400", date: day(-45), journalId: bank, outletId: hq, allocations: [{ invoiceId: first.id, amount: "400" }] });
  const second = await invoice(star, day(-20), "500");
  await invoice(star, day(-15), "100", "out_refund", { originalInvoiceId: second.id });
  await invoice(star, day(-3), "250");
  await invoice(noMail, day(-2), "75");
});
afterAll(closePools);

describe("customer statement", () => {
  it("shows the opening balance, each document with a running balance, and the closing balance", async () => {
    const st = await customerStatement(boss, star, { from: day(-30), to: day(0) });
    expect(st.opening).toBe("600.00"); // 1000 - 400 before the period
    expect(st.rows.map((r) => [r.type, r.debit, r.credit, r.balance])).toEqual([
      ["Invoice", "500.00", "0.00", "1100.00"],
      ["Credit note", "0.00", "100.00", "1000.00"],
      ["Invoice", "250.00", "0.00", "1250.00"],
    ]);
    expect(st.closing).toBe("1250.00");
  });

  it("with nothing in the period, opening and closing are the same", async () => {
    const st = await customerStatement(boss, star, { from: day(-48), to: day(-46) });
    expect(st.rows).toEqual([]);
    expect(st.opening).toBe("1000.00");
    expect(st.closing).toBe("1000.00");
  });

  it("counts a payment as a credit on the day it was made", async () => {
    const st = await customerStatement(boss, star, { from: day(-60), to: day(-40) });
    expect(st.rows.map((r) => r.type)).toEqual(["Invoice", "Payment"]);
    expect(st.opening).toBe("0.00");
    expect(st.closing).toBe("600.00");
  });

  it("reports what is overdue today (due 10 days after the invoice date)", async () => {
    const st = await customerStatement(boss, star, { from: day(-30), to: day(0) });
    // 1000 invoice: 600 left, due 40 days ago; 500 invoice less 100 credit: 400 left, due 10 days ago; 250 invoice due in 7 days.
    expect(st.overdue).toBe("1000.00");
  });

  it("refuses a bad period, an unknown customer, and people who cannot read invoices", async () => {
    await expect(customerStatement(boss, star, { from: day(0), to: day(-1) })).rejects.toBeInstanceOf(UserError);
    await expect(customerStatement(boss, star, { from: "nope", to: day(0) })).rejects.toBeInstanceOf(UserError);
    await expect(customerStatement(boss, "00000000-0000-4000-8000-000000000000", { from: day(-1), to: day(0) })).rejects.toBeInstanceOf(UserError);
    await expect(customerStatement(await newUser(t, "nobody"), star, { from: day(-1), to: day(0) })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("sending statements", () => {
  it("emails one customer their statement in the company's wording", async () => {
    await sendStatement(boss, star, { from: day(-30), to: day(0) });
    const mail = (await withTenant(t, (tx) => tx.query("SELECT to_email, subject, body FROM outbox WHERE to_email = 'star@example.test'"))).rows;
    expect(mail).toHaveLength(1);
    expect(mail[0].subject).toContain("account statement");
    expect(mail[0].body).toContain("Balance now: 1250.00");
    expect(mail[0].body).toContain("Of which overdue: 1000.00");
  });

  it("lists customers who owe something and sends to those with an address", async () => {
    expect((await statementCandidates(boss)).map((c) => [c.party_name, c.total]).sort()).toEqual([["No Mail", "75.00"], ["Star Kebab", "1250.00"]]);
    const r = await sendAllStatements(boss, { from: day(-30), to: day(0) });
    expect(r).toEqual({ sent: 1, noEmail: 1 });
    await expect(sendStatement(boss, noMail, { from: day(-30), to: day(0) })).rejects.toThrow("no email address");
  });

  it("is refused for someone who may only read", async () => {
    await expect(sendStatement(reader, star, { from: day(-30), to: day(0) })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
