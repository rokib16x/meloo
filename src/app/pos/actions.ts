"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkout, closeSession, recordCashMove, createRegister, openSession, refundOrder, type CheckoutInput } from "@modules/pos/service";
import { createParty, listParties } from "@modules/contacts/service";
import { receiptLink } from "@modules/pos/receipt-link";
import { addSlide, createDisplayLink, pushDisplay, removeSlide } from "@modules/pos/display";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

async function run(work: () => Promise<unknown>, ok: string, to?: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/pos", "layout");
  revalidatePath("/inventory", "layout");
  revalidatePath("/accounting", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

export async function addRegisterAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => createRegister(s, { outletId: str(f, "outletId"), name: str(f, "name"), defaultTaxRate: str(f, "defaultTaxRate") || "0" }), t("Register added."));
}

export async function openShiftAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  const registerId = str(f, "registerId");
  return run(() => openSession(s, { registerId, openingCash: str(f, "openingCash") || "0", note: str(f, "note") }), t("Shift opened."), `/pos/register/${registerId}`);
}

export async function closeShiftAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  const id = str(f, "sessionId");
  return run(() => closeSession(s, { sessionId: id, countedCash: str(f, "countedCash"), note: str(f, "note") }), t("Shift closed."), `/pos/shifts/${id}`);
}

export async function refundAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  const lines = [...f.keys()].filter((k) => k.startsWith("qty_")).map((k) => ({ lineId: k.slice(4), qty: str(f, k), restock: f.get("restock_" + k.slice(4)) === "on" })).filter((l) => Number(l.qty) > 0);
  const orderId = str(f, "orderId");
  return run(() => refundOrder(s, { orderId, sessionId: str(f, "sessionId"), method: (str(f, "method") || "cash") as "cash", lines }), t("Refund done."), `/pos/orders/${orderId}`);
}

/** Called by the till screen: returns the receipt summary instead of redirecting so the next sale starts at once. */
export async function checkoutAction(input: CheckoutInput): Promise<{ ok: true; number: string; total: string; change: string; orderId: string } | { ok: false; message: string }> {
  const s = await requireSession();
  const t = await getT();
  try {
    const o = await checkout(s, input);
    revalidatePath("/inventory", "layout");
    return { ok: true, number: o.number, total: o.total, change: o.change_given, orderId: o.id };
  } catch (e) {
    const r = failure(e);
    return { ok: false, message: r?.message ?? t("Something went wrong.") };
  }
}

// ---- till helpers: gift cards and loyalty points
export async function giftBalanceAction(code: string): Promise<string | null> {
  const s = await requireSession();
  const { giftBalance } = await import("@modules/retail/service");
  return giftBalance(s, code).catch(() => null);
}
export async function loyaltyAction(customerId: string): Promise<{ enabled: boolean; points: number; pointValue: string } | null> {
  const s = await requireSession();
  const { loyaltyFor } = await import("@modules/retail/service");
  return loyaltyFor(s, customerId).catch(() => null);
}

// ---- till helpers: scanning, list prices, batches and prescriptions
export async function lookupAction(code: string): Promise<{ productId: string; name: string; qty: string } | null> {
  const s = await requireSession();
  const { lookupCode } = await import("@modules/pos/service");
  return lookupCode(s, code).catch(() => null);
}
export async function quoteAction(input: { outletId: string; customerId?: string; coupons?: string[]; lines: { productId: string; qty: string }[] }): Promise<string[] | null> {
  const s = await requireSession();
  const { quotePrices } = await import("@modules/pos/service");
  return quotePrices(s, input).catch(() => null);
}
export async function batchesAction(outletId: string, productId: string): Promise<{ lotId: string | null; code: string | null; expiry: string | null; qty: string; daysLeft: number | null; expired: boolean }[]> {
  const s = await requireSession();
  const { batchesFor } = await import("@modules/pos_stock/service");
  return batchesFor(s, outletId, productId).catch(() => []);
}
export async function rxLinesAction(patientId: string, productId: string): Promise<{ id: string; number: string; remaining: string; validUntil: string; directions: string | null }[]> {
  const s = await requireSession();
  const { listPrescriptions } = await import("@modules/pharmacy/service");
  const list = await listPrescriptions(s, { patientId, onlyOpen: true }).catch(() => []);
  return list.flatMap((rx) => rx.lines.filter((l) => l.product_id === productId && Number(l.remaining) > 0).map((l) => ({ id: l.id, number: rx.number, remaining: String(Number(l.remaining)), validUntil: rx.valid_until, directions: l.directions })));
}

/** A link for a screen on another device. Returns the path; the till shows it as a QR code. */
export async function displayLinkAction(sessionId: string): Promise<{ ok: true; path: string } | { ok: false; message: string }> {
  const s = await requireSession();
  try {
    return { ok: true, ...(await createDisplayLink(s, sessionId)) };
  } catch (e) {
    return { ok: false, message: failure(e)?.message ?? "" };
  }
}

/** Sends the basket to screens linked to this shift. Failures are silent: the sale never waits on the customer screen. */
export async function pushDisplayAction(sessionId: string, payload: unknown): Promise<void> {
  const s = await requireSession();
  await pushDisplay(s, sessionId, payload).catch(() => undefined);
}

export async function cashMoveAction(sessionId: string, kind: "in" | "out", amount: string, reason: string): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await recordCashMove(s, { sessionId, kind, amount, reason });
  } catch (e) {
    return failure(e);
  }
  return { ok: true, message: kind === "in" ? t("Cash added to the drawer.") : t("Cash taken out of the drawer.") };
}

const digits = (v: string) => v.replace(/\D/g, "");

/** The customer with this phone number, if the shop already has them. Numbers match on digits, so spaces and dashes don't matter. */
export async function customerByPhoneAction(phone: string): Promise<{ id: string; name: string } | null> {
  const s = await requireSession();
  const d = digits(phone);
  if (d.length < 5) return null;
  const rows = (await listParties(s, { q: d.slice(-4), pageSize: 100 }).catch(() => ({ rows: [] as { id: string; name: string; phone: string | null; is_customer: boolean }[] }))).rows;
  const hit = rows.find((r) => {
    const rd = digits(r.phone ?? "");
    return r.is_customer && rd.length >= 5 && (rd.endsWith(d.slice(-10)) || d.endsWith(rd.slice(-10)));
  });
  return hit ? { id: hit.id, name: hit.name } : null;
}

/** A new member from the till: a name and a phone number is enough. */
export async function addMemberAction(name: string, phone: string): Promise<{ ok: true; id: string; name: string } | { ok: false; message: string }> {
  const s = await requireSession();
  try {
    const p = await createParty(s, { kind: "person", name, phone, isCustomer: true });
    return { ok: true, id: p.id, name: p.name };
  } catch (e) {
    return { ok: false, message: failure(e)?.message ?? "" };
  }
}

/** The QR link for a receipt, for the customer screen. A failure just means no QR. */
export async function receiptLinkAction(orderId: string): Promise<string | null> {
  const s = await requireSession();
  return receiptLink(s, orderId).catch(() => null);
}

export async function addSlideAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => addSlide(s, { title: str(f, "title"), body: str(f, "body"), imageUrl: str(f, "imageUrl") }), t("Slide added."));
}

export async function removeSlideAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => removeSlide(s, str(f, "id")), t("Slide removed."));
}
