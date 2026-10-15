"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkout, closeSession, createRegister, openSession, refundOrder, type CheckoutInput } from "@modules/pos/service";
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
  return run(() => openSession(s, { registerId, openingCash: str(f, "openingCash") || "0" }), t("Shift opened."), `/pos/register/${registerId}`);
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
