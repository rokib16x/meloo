import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listJournals, trialBalance } from "../modules/accounting/service";
import { postInvoice, saveInvoice } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { bookPaidTransaction, createPayLink, finishTestPayment, listProviders, listTransactions, receiveCallback, saveProvider, startPayment, viewPayLink } from "../modules/payments_online/service";
import { verifyStripeSignature, type Fetcher } from "../modules/payments_online/providers";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, clerk: Ctx;
let hq: string, bank: string, cust: string;
const TODAY = new Date().toISOString().slice(0, 10);
const BASE = "https://shop.example";
const WHSEC = "whsec_test_secret";

const newInvoice = async (amount = "1000") => {
  const d = await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: TODAY, lines: [{ description: "Catering", qty: "1", unitPrice: amount }] });
  return postInvoice(boss, d.id);
};
const stripeEvent = (reference: string, over: Record<string, unknown> = {}) =>
  JSON.stringify({ type: "checkout.session.completed", data: { object: { id: "cs_1", client_reference_id: reference, payment_status: "paid", amount_total: 100000, currency: "bdt", ...over } } });
const stripeHeaders = (raw: string, secret = WHSEC, ts = Math.floor(Date.now() / 1000)) => new Headers({ "stripe-signature": `t=${ts},v1=${createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex")}` });
const fakeFetch = (responses: Record<string, unknown>): Fetcher => async (url) => {
  const hit = Object.entries(responses).find(([k]) => url.includes(k));
  return { ok: !!hit, status: hit ? 200 : 404, json: async () => hit?.[1] ?? {} };
};
const refFrom = async (invoiceId: string) => (await listTransactions(boss, { invoiceId }))[0]!;
const reference = async (invoiceId: string) => withTenant(t, async (tx) => (await tx.query("SELECT reference FROM pay_transaction WHERE invoice_id = $1 ORDER BY created_at DESC LIMIT 1", [invoiceId])).rows[0].reference as string);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("payonline");
  await installModules(t, catalogue, ["billing", "payments_online"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Billing Manager", "Online Payments Manager"].map(id));
  hq = await withTenant(t, rootOutletId);
  bank = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
  cust = (await createParty(boss, { name: "Star Kebab", isCustomer: true, email: "pay@starkebab.test" })).id;
  clerk = await newUser(t, "cleo");
  await setUserRoles(boss, clerk.userId, [id("Billing Clerk")]);
  await saveProvider(boss, { code: "test", enabled: true, mode: "test", journalId: bank, outletId: hq });
  await saveProvider(boss, { code: "stripe", enabled: true, mode: "test", journalId: bank, outletId: hq, config: { secretKey: "sk_test_abc", webhookSecret: WHSEC } });
});
afterAll(closePools);

describe("payment service settings", () => {
  it("keep secrets hidden once saved, and a blank secret keeps the old one", async () => {
    const stripe = (await listProviders(boss)).find((p) => p.code === "stripe")!;
    expect(stripe).toMatchObject({ enabled: true, mode: "test" });
    expect(stripe.fields.find((f) => f.key === "secretKey")).toMatchObject({ set: true, value: "" });
    await saveProvider(boss, { code: "stripe", enabled: true, mode: "test", journalId: bank, outletId: hq, config: { secretKey: "", webhookSecret: "" } });
    expect((await listProviders(boss)).find((p) => p.code === "stripe")!.fields.every((f) => f.set)).toBe(true);
    const raw = await withTenant(t, async (tx) => (await tx.query("SELECT config_enc FROM pay_provider WHERE code = 'stripe'")).rows[0].config_enc as string);
    expect(raw).not.toContain("sk_test_abc");
  });

  it("refuse to switch a service on with its keys missing, and to be changed by people without the role", async () => {
    await expect(saveProvider(boss, { code: "sslcommerz", enabled: true, mode: "test", journalId: bank, outletId: hq })).rejects.toThrow("Store ID");
    await expect(saveProvider(clerk, { code: "test", enabled: true, mode: "test", journalId: bank, outletId: hq })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveProvider(boss, { code: "nope", enabled: true, mode: "test", journalId: bank, outletId: hq })).rejects.toThrow("isn't available");
  });
});

describe("paying an invoice through a link", () => {
  it("shows the customer what they owe and the services that are on, and nothing for a wrong link", async () => {
    const inv = await newInvoice("1500");
    const { token } = await createPayLink(boss, inv.id);
    const v = await viewPayLink(token);
    expect(v).toMatchObject({ number: inv.number, party_name: "Star Kebab", residual: "1500.00" });
    expect(v!.providers.map((p) => p.code).sort()).toEqual(["stripe", "test"]);
    expect(await viewPayLink(`${token}x`)).toBeNull();
    expect(await viewPayLink("junk")).toBeNull();
    const again = await createPayLink(boss, inv.id);
    expect(await viewPayLink(token)).toBeNull();
    expect(await viewPayLink(again.token)).not.toBeNull();
  });

  it("books the payment and settles the invoice when the test service reports success", async () => {
    const inv = await newInvoice("1000");
    const { token } = await createPayLink(boss, inv.id);
    const { redirectUrl } = await startPayment(token, "test", BASE);
    expect(redirectUrl).toMatch(/^https:\/\/shop\.example\/pay\/test\//);
    const ref = await reference(inv.id);
    expect(await finishTestPayment(ref, "done")).toBe(true);
    expect(await finishTestPayment(ref, "done")).toBe(true); // a second message changes nothing
    const tr = await refFrom(inv.id);
    expect(tr).toMatchObject({ state: "done", amount: "1000.00", provider: "test" });
    expect(tr.payment_number).toMatch(/^RCT-/);
    expect(await viewPayLink(token)).toMatchObject({ residual: "0.00" });
    await expect(startPayment(token, "test", BASE)).rejects.toThrow("already paid");
    const bankLine = (await trialBalance(boss)).rows.find((r) => Number(r.balance) === 1000 && r.code !== "1100");
    expect(bankLine).toBeDefined();
  });

  it("leaves the invoice open when the customer cancels or the payment fails", async () => {
    const inv = await newInvoice("700");
    const { token } = await createPayLink(boss, inv.id);
    await startPayment(token, "test", BASE);
    await finishTestPayment(await reference(inv.id), "cancelled");
    expect((await refFrom(inv.id)).state).toBe("cancelled");
    expect(await viewPayLink(token)).toMatchObject({ residual: "700.00" });
    await startPayment(token, "test", BASE);
    await finishTestPayment(await reference(inv.id), "failed");
    expect((await refFrom(inv.id)).state).toBe("failed");
  });

  it("only offers customer invoices that are posted and unpaid", async () => {
    const draft = await saveInvoice(boss, { kind: "out_invoice", outletId: hq, partyId: cust, invoiceDate: TODAY, lines: [{ description: "x", qty: "1", unitPrice: "10" }] });
    await expect(createPayLink(boss, draft.id)).rejects.toThrow("Post the invoice");
    await expect(createPayLink(clerk, (await newInvoice()).id)).resolves.toBeDefined();
  });
});

describe("when booking fails", () => {
  it("keeps the money as received with the reason, and lets a person book it once the cause is fixed", async () => {
    const inv = await newInvoice("900");
    const { token } = await createPayLink(boss, inv.id);
    await startPayment(token, "test", BASE);
    await withTenant(t, (tx) => tx.query("UPDATE journal SET is_active = false WHERE id = $1", [bank])); // the bank journal is switched off, so booking is refused
    await finishTestPayment(await reference(inv.id), "done");
    const stuck = await refFrom(inv.id);
    expect(stuck.state).toBe("paid");
    expect(stuck.error).toContain("Money received but not booked");
    await expect(bookPaidTransaction(boss, stuck.id)).rejects.toThrow();
    await withTenant(t, (tx) => tx.query("UPDATE journal SET is_active = true WHERE id = $1", [bank]));
    await bookPaidTransaction(boss, stuck.id);
    expect(await refFrom(inv.id)).toMatchObject({ state: "done", error: null });
    expect(await viewPayLink(token)).toMatchObject({ residual: "0.00" });
    await expect(bookPaidTransaction(boss, stuck.id)).rejects.toThrow("received but not booked");
  });
});

describe("Stripe", () => {
  it("starts a checkout session and books the payment from a correctly signed message", async () => {
    const inv = await newInvoice("1000");
    const { token } = await createPayLink(boss, inv.id);
    const seen: string[] = [];
    const fetcher: Fetcher = async (url, init) => { seen.push(`${url} ${init?.body ?? ""}`); return { ok: true, status: 200, json: async () => ({ id: "cs_1", url: "https://checkout.stripe.test/c/1" }) }; };
    const { redirectUrl } = await startPayment(token, "stripe", BASE, fetcher);
    expect(redirectUrl).toBe("https://checkout.stripe.test/c/1");
    const ref = await reference(inv.id);
    expect(seen[0]).toContain("api.stripe.com/v1/checkout/sessions");
    expect(seen[0]).toContain(`client_reference_id=${ref}`);
    expect(seen[0]).toContain("unit_amount%5D=100000");
    const raw = stripeEvent(ref);
    expect(await receiveCallback("stripe", { headers: stripeHeaders(raw), raw })).toEqual({ handled: true });
    expect(await refFrom(inv.id)).toMatchObject({ state: "done" });
  });

  it("ignores a message with a wrong signature, an old one, or the wrong amount", async () => {
    const inv = await newInvoice("1000");
    const { token } = await createPayLink(boss, inv.id);
    await startPayment(token, "stripe", BASE, async () => ({ ok: true, status: 200, json: async () => ({ id: "cs_2", url: "https://checkout.stripe.test/c/2" }) }));
    const ref = await reference(inv.id);
    const raw = stripeEvent(ref);
    expect((await receiveCallback("stripe", { headers: stripeHeaders(raw, "whsec_other"), raw })).handled).toBe(false);
    expect((await receiveCallback("stripe", { headers: stripeHeaders(raw, WHSEC, Math.floor(Date.now() / 1000) - 3600), raw })).handled).toBe(false);
    expect((await receiveCallback("stripe", { headers: new Headers(), raw })).handled).toBe(false);
    expect((await refFrom(inv.id)).state).toBe("pending");
    const cheap = stripeEvent(ref, { amount_total: 100 });
    await receiveCallback("stripe", { headers: stripeHeaders(cheap), raw: cheap });
    expect(await refFrom(inv.id)).toMatchObject({ state: "failed" });
    expect((await refFrom(inv.id)).error).toContain("expected 1000.00");
  });

  it("verifies signatures the way Stripe signs them", () => {
    const raw = '{"a":1}';
    const ts = 1_700_000_000;
    const sig = `t=${ts},v1=${createHmac("sha256", "s").update(`${ts}.${raw}`).digest("hex")}`;
    expect(verifyStripeSignature(raw, sig, "s", ts * 1000)).toBe(true);
    expect(verifyStripeSignature(raw + " ", sig, "s", ts * 1000)).toBe(false);
    expect(verifyStripeSignature(raw, sig, "s", (ts + 301) * 1000)).toBe(false);
  });
});

describe("SSLCommerz", () => {
  it("asks the service to confirm a validation id before booking, and rejects one it does not know", async () => {
    await saveProvider(boss, { code: "sslcommerz", enabled: true, mode: "test", journalId: bank, outletId: hq, config: { storeId: "store1", storePassword: "pw" } });
    const inv = await newInvoice("1200");
    const { token } = await createPayLink(boss, inv.id);
    const { redirectUrl } = await startPayment(token, "sslcommerz", BASE, fakeFetch({ "gwprocess/v4": { status: "SUCCESS", GatewayPageURL: "https://sandbox.sslcommerz.test/pay/1", sessionkey: "SK1" } }));
    expect(redirectUrl).toBe("https://sandbox.sslcommerz.test/pay/1");
    const ref = await reference(inv.id);
    const raw = new URLSearchParams({ tran_id: ref, status: "VALID", val_id: "VAL1" }).toString();
    expect((await receiveCallback("sslcommerz", { headers: new Headers(), raw }, fakeFetch({ validationserverAPI: { status: "INVALID_TRANSACTION" } }))).handled).toBe(false);
    expect((await refFrom(inv.id)).state).toBe("pending");
    expect((await receiveCallback("sslcommerz", { headers: new Headers(), raw }, fakeFetch({ validationserverAPI: { status: "VALID", tran_id: ref, amount: "1200.00", currency: "BDT", bank_tran_id: "BK9" } }))).handled).toBe(true);
    expect(await refFrom(inv.id)).toMatchObject({ state: "done", amount: "1200.00" });
  });
});
