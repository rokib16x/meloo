"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkout, closeSession, createRegister, openSession, refundOrder, type CheckoutInput } from "@modules/pos/service";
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
  return run(() => createRegister(s, { outletId: str(f, "outletId"), name: str(f, "name"), defaultTaxRate: str(f, "defaultTaxRate") || "0" }), "Register added.");
}

export async function openShiftAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const registerId = str(f, "registerId");
  return run(() => openSession(s, { registerId, openingCash: str(f, "openingCash") || "0" }), "Shift opened.", `/pos/register/${registerId}`);
}

export async function closeShiftAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const id = str(f, "sessionId");
  return run(() => closeSession(s, { sessionId: id, countedCash: str(f, "countedCash"), note: str(f, "note") }), "Shift closed.", `/pos/shifts/${id}`);
}

export async function refundAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const lines = [...f.keys()].filter((k) => k.startsWith("qty_")).map((k) => ({ lineId: k.slice(4), qty: str(f, k), restock: f.get("restock_" + k.slice(4)) === "on" })).filter((l) => Number(l.qty) > 0);
  const orderId = str(f, "orderId");
  return run(() => refundOrder(s, { orderId, sessionId: str(f, "sessionId"), method: (str(f, "method") || "cash") as "cash", lines }), "Refund done.", `/pos/orders/${orderId}`);
}

/** Called by the till screen: returns the receipt summary instead of redirecting so the next sale starts at once. */
export async function checkoutAction(input: CheckoutInput): Promise<{ ok: true; number: string; total: string; change: string; orderId: string } | { ok: false; message: string }> {
  const s = await requireSession();
  try {
    const o = await checkout(s, input);
    revalidatePath("/inventory", "layout");
    return { ok: true, number: o.number, total: o.total, change: o.change_given, orderId: o.id };
  } catch (e) {
    const r = failure(e);
    return { ok: false, message: r?.message ?? "Something went wrong." };
  }
}
