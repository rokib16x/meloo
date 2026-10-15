"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cancelPurchaseOrder, confirmPurchaseOrder, deletePurchaseOrder, savePurchaseOrder } from "@modules/purchase/service";
import { createReceipt, deleteDraftReceipt, validateReceipt } from "@modules/purchase_stock/service";
import { requireSession } from "@/platform/auth/next";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

function lines(f: FormData) {
  try {
    const rows = JSON.parse(str(f, "lines")) as { productId: string; qty: string; price: string; taxRate: string }[];
    return rows.map((r) => ({ productId: r.productId, qty: r.qty, unitCost: r.price, taxRate: r.taxRate }));
  } catch {
    return [];
  }
}

export async function saveOrderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    const o = await savePurchaseOrder(s, { id: str(f, "id"), outletId: str(f, "outletId"), supplierId: str(f, "supplierId"), expectedDate: str(f, "expectedDate"), note: str(f, "note"), tags: Object.fromEntries(f.getAll("tag").map(String).filter(Boolean).map((v) => v.split(":") as [string, string])), lines: lines(f) });
    revalidatePath("/purchase");
    if (!str(f, "id")) redirect(`/purchase/${o.id}`);
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  return { ok: true, message: "Saved." };
}

async function run(work: () => Promise<unknown>, ok: string, id?: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/purchase", "layout");
  if (id === "list") redirect("/purchase");
  return { ok: true, message: ok };
}

export async function confirmOrderAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => confirmPurchaseOrder(s, str(f, "id")), "Order confirmed.");
}
export async function cancelOrderAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => cancelPurchaseOrder(s, str(f, "id")), "Order cancelled.");
}
export async function deleteOrderAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => deletePurchaseOrder(s, str(f, "id")), "Deleted.", "list");
}

export async function createReceiptAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const rows: { orderLineId: string; qty: string; lotCode: string; expiryDate: string }[] = [];
  for (const id of f.getAll("lineId").map(String)) {
    const qty = str(f, `qty:${id}`).trim();
    if (qty && Number(qty) !== 0) rows.push({ orderLineId: id, qty, lotCode: str(f, `lot:${id}`), expiryDate: str(f, `exp:${id}`) });
  }
  return run(() => createReceipt(s, { orderId: str(f, "orderId"), locationId: str(f, "locationId"), lines: rows }), "Receipt drafted. Validate it when the goods are in.");
}
export async function validateReceiptAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => validateReceipt(s, str(f, "id")), "Goods received into stock.");
}
export async function deleteReceiptAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => deleteDraftReceipt(s, str(f, "id")), "Draft receipt deleted.");
}
