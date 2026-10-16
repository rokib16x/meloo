import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * A payment service, seen from the shop's side. Each one knows how to start a checkout for an amount and how to read the message it sends back.
 * Adding a service means adding one entry here; the rest (links, transactions, booking the payment) is shared.
 */
export interface CheckoutInput { reference: string; amount: string; currency: string; description: string; successUrl: string; cancelUrl: string; callbackUrl: string; baseUrl: string; customerName: string; customerEmail?: string }
export interface CheckoutResult { redirectUrl: string; providerRef?: string }
/** What a provider's message means. `reference` is ours; the amount is what the provider says it took. */
export interface Outcome { reference: string; state: "done" | "failed" | "cancelled"; providerRef?: string; amount?: string; currency?: string }
export interface Fetcher { (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }): Promise<{ ok: boolean; status: number; json(): Promise<unknown> }> }

export interface ProviderDef {
  code: string;
  label: string;
  /** The settings a company fills in. Secret ones are never shown again. */
  fields: { key: string; label: string; secret?: boolean; hint?: string }[];
  checkout(config: Record<string, string>, mode: "test" | "live", input: CheckoutInput, fetcher: Fetcher): Promise<CheckoutResult>;
  /** Read a message posted to our callback address. Return null when it is not something we can trust or understand. */
  outcome(config: Record<string, string>, mode: "test" | "live", msg: { headers: Headers; raw: string }, fetcher: Fetcher): Promise<Outcome | null>;
  /** The reference in a message, read before it is trusted, only to find which company's settings to check it with. */
  peekReference(raw: string): string | null;
}

const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
const eq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// ---------------------------------------------------------------- built-in test provider

/** For trying the whole flow without a payment service: the customer lands on a page of ours and chooses "pay" or "fail". */
const testProvider: ProviderDef = {
  code: "test",
  label: "Test payments (no real money)",
  fields: [],
  async checkout(_c, _m, i) {
    return { redirectUrl: `${i.baseUrl}/pay/test/${encodeURIComponent(i.reference)}`, providerRef: `test-${i.reference.slice(-8)}` };
  },
  async outcome(_c, _m, msg) {
    const p = new URLSearchParams(msg.raw);
    const reference = p.get("reference");
    const result = p.get("result");
    if (!reference || (result !== "done" && result !== "failed" && result !== "cancelled")) return null;
    return { reference, state: result, providerRef: `test-${reference.slice(-8)}` };
  },
  peekReference: (raw) => new URLSearchParams(raw).get("reference"),
};

// ---------------------------------------------------------------- Stripe (Checkout Sessions)

/** Check a Stripe-Signature header: HMAC-SHA256 over "timestamp.body" with the webhook secret, no older than five minutes. */
export function verifyStripeSignature(raw: string, header: string | null, secret: string, now = Date.now()): boolean {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=") as [string, string]));
  const t = parts.t;
  if (!t || !/^\d+$/.test(t) || Math.abs(now / 1000 - Number(t)) > 300) return false;
  const want = createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  return header.split(",").some((p) => p.startsWith("v1=") && eq(p.slice(3), want));
}

const stripeProvider: ProviderDef = {
  code: "stripe",
  label: "Stripe (cards)",
  fields: [
    { key: "secretKey", label: "Secret key", secret: true, hint: "sk_test_… or sk_live_…" },
    { key: "webhookSecret", label: "Webhook signing secret", secret: true, hint: "whsec_…" },
  ],
  async checkout(c, _m, i, fetcher) {
    if (!c.secretKey) throw new Error("Stripe is missing its secret key.");
    const res = await fetcher("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { Authorization: `Bearer ${c.secretKey}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: form({
        mode: "payment", client_reference_id: i.reference, success_url: i.successUrl, cancel_url: i.cancelUrl,
        "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": i.currency.toLowerCase(),
        "line_items[0][price_data][unit_amount]": String(Math.round(Number(i.amount) * 100)), "line_items[0][price_data][product_data][name]": i.description,
        ...(i.customerEmail ? { customer_email: i.customerEmail } : {}),
      }),
    });
    const j = (await res.json()) as { id?: string; url?: string; error?: { message?: string } };
    if (!res.ok || !j.url) throw new Error(j.error?.message ?? "Stripe refused to start the payment.");
    return { redirectUrl: j.url, providerRef: j.id };
  },
  async outcome(c, _m, msg) {
    if (!verifyStripeSignature(msg.raw, msg.headers.get("stripe-signature"), c.webhookSecret ?? "")) return null;
    const e = JSON.parse(msg.raw) as { type?: string; data?: { object?: { id?: string; client_reference_id?: string; payment_status?: string; amount_total?: number; currency?: string } } };
    const o = e.data?.object;
    if (!o?.client_reference_id) return null;
    if (e.type === "checkout.session.completed" || e.type === "checkout.session.async_payment_succeeded") {
      if (o.payment_status !== "paid") return null;
      return { reference: o.client_reference_id, state: "done", providerRef: o.id, amount: o.amount_total !== undefined ? (o.amount_total / 100).toFixed(2) : undefined, currency: o.currency?.toUpperCase() };
    }
    if (e.type === "checkout.session.async_payment_failed") return { reference: o.client_reference_id, state: "failed", providerRef: o.id };
    if (e.type === "checkout.session.expired") return { reference: o.client_reference_id, state: "cancelled", providerRef: o.id };
    return null;
  },
  peekReference(raw) {
    try { return (JSON.parse(raw) as { data?: { object?: { client_reference_id?: string } } }).data?.object?.client_reference_id ?? null; } catch { return null; }
  },
};

// ---------------------------------------------------------------- SSLCommerz (cards, mobile wallets and banks in Bangladesh)

const sslHost = (mode: "test" | "live") => (mode === "live" ? "https://securepay.sslcommerz.com" : "https://sandbox.sslcommerz.com");

const sslcommerzProvider: ProviderDef = {
  code: "sslcommerz",
  label: "SSLCommerz (cards, bKash, Nagad, banks)",
  fields: [{ key: "storeId", label: "Store ID" }, { key: "storePassword", label: "Store password", secret: true }],
  async checkout(c, mode, i, fetcher) {
    if (!c.storeId || !c.storePassword) throw new Error("SSLCommerz is missing its store ID or password.");
    const res = await fetcher(`${sslHost(mode)}/gwprocess/v4/api.php`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form({
        store_id: c.storeId, store_passwd: c.storePassword, total_amount: i.amount, currency: i.currency, tran_id: i.reference,
        success_url: i.callbackUrl, fail_url: i.callbackUrl, cancel_url: i.callbackUrl, ipn_url: i.callbackUrl,
        cus_name: i.customerName, cus_email: i.customerEmail ?? "customer@example.com", cus_add1: "-", cus_city: "-", cus_country: "Bangladesh", cus_phone: "-",
        shipping_method: "NO", product_name: i.description, product_category: "service", product_profile: "non-physical-goods",
      }),
    });
    const j = (await res.json()) as { status?: string; GatewayPageURL?: string; failedreason?: string; sessionkey?: string };
    if (!res.ok || j.status !== "SUCCESS" || !j.GatewayPageURL) throw new Error(j.failedreason ?? "SSLCommerz refused to start the payment.");
    return { redirectUrl: j.GatewayPageURL, providerRef: j.sessionkey };
  },
  async outcome(c, mode, msg, fetcher) {
    const p = new URLSearchParams(msg.raw);
    const reference = p.get("tran_id");
    const status = p.get("status");
    if (!reference) return null;
    if (status === "CANCELLED") return { reference, state: "cancelled" };
    if (status === "FAILED") return { reference, state: "failed" };
    const valId = p.get("val_id");
    if (!valId || (status !== "VALID" && status !== "VALIDATED")) return null;
    // The message itself is not trusted: ask SSLCommerz whether this validation id is real, and for how much.
    const res = await fetcher(`${sslHost(mode)}/validator/api/validationserverAPI.php?${form({ val_id: valId, store_id: c.storeId ?? "", store_passwd: c.storePassword ?? "", format: "json" })}`);
    const j = (await res.json()) as { status?: string; tran_id?: string; amount?: string; currency?: string; bank_tran_id?: string };
    if (!res.ok || (j.status !== "VALID" && j.status !== "VALIDATED") || j.tran_id !== reference) return null;
    return { reference, state: "done", providerRef: j.bank_tran_id ?? valId, amount: j.amount, currency: j.currency };
  },
  peekReference: (raw) => new URLSearchParams(raw).get("tran_id"),
};

const ALL: Record<string, ProviderDef> = { test: testProvider, stripe: stripeProvider, sslcommerz: sslcommerzProvider };
/** The test service books real entries on a callback nobody signs, so on a production server it stays off unless someone sets MELOO_ALLOW_TEST_PAYMENTS=1. */
const testAllowed = () => process.env.NODE_ENV !== "production" || process.env.MELOO_ALLOW_TEST_PAYMENTS === "1";
export const providerDef = (code: string): ProviderDef | undefined => (code === "test" && !testAllowed() ? undefined : ALL[code]);
export const availableProviders = (): ProviderDef[] => Object.keys(ALL).map((c) => providerDef(c)).filter((d): d is ProviderDef => !!d);
