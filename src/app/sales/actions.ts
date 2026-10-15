"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cancelSalesOrder, confirmSalesOrder, deleteSalesOrder, saveSalesOrder } from "@modules/sales/service";
import { createDelivery, deleteDraftDelivery, validateDelivery } from "@modules/sales_stock/service";
import { requireSession } from "@/platform/auth/next";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

function lines(f: FormData) {
  try {
    const rows = JSON.parse(str(f, "lines")) as { productId: string; qty: string; price: string; discount?: string; taxRate: string }[];
    return rows.map((r) => ({ productId: r.productId, qty: r.qty, unitPrice: r.price, discountPct: r.discount ?? "0", taxRate: r.taxRate }));
  } catch {
    return [];
  }
}

export async function saveOrderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    const o = await saveSalesOrder(s, { id: str(f, "id"), outletId: str(f, "outletId"), customerId: str(f, "customerId"), validUntil: str(f, "validUntil"), note: str(f, "note"), tags: Object.fromEntries(f.getAll("tag").map(String).filter(Boolean).map((v) => v.split(":") as [string, string])), lines: lines(f) });
    revalidatePath("/sales");
    if (!str(f, "id")) redirect(`/sales/${o.id}`);
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  return { ok: true, message: "Saved." };
}

async function run(work: () => Promise<unknown>, ok: string, to?: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/sales", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

export async function confirmOrderAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => confirmSalesOrder(s, str(f, "id")), "Order confirmed.");
}
export async function cancelOrderAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => cancelSalesOrder(s, str(f, "id")), "Order cancelled.");
}
export async function deleteOrderAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => deleteSalesOrder(s, str(f, "id")), "Deleted.", "/sales");
}

export async function createDeliveryAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const rows: { orderLineId: string; qty: string }[] = [];
  for (const id of f.getAll("lineId").map(String)) {
    const qty = str(f, `qty:${id}`).trim();
    if (qty && Number(qty) !== 0) rows.push({ orderLineId: id, qty });
  }
  return run(() => createDelivery(s, { orderId: str(f, "orderId"), locationId: str(f, "locationId"), strategy: str(f, "strategy") === "fifo" ? "fifo" : "fefo", lines: rows }), "Delivery drafted. Validate it when the goods leave.");
}
export async function validateDeliveryAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => validateDelivery(s, str(f, "id")), "Goods delivered out of stock.");
}
export async function deleteDeliveryAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => deleteDraftDelivery(s, str(f, "id")), "Draft delivery deleted.");
}
