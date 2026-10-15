"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cancelPurchaseOrder, confirmPurchaseOrder, deletePurchaseOrder, removeVendorPrice, savePurchaseOrder, setVendorPrice } from "@modules/purchase/service";
import { awardRfq, cancelRfq, createRfq, recordQuote } from "@modules/purchase/rfq";
import { draftSuggestedOrders } from "@modules/purchase_stock/suggest";
import { createReceipt, deleteDraftReceipt, validateReceipt } from "@modules/purchase_stock/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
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
  const t = await getT();
  try {
    const o = await savePurchaseOrder(s, { id: str(f, "id"), outletId: str(f, "outletId"), supplierId: str(f, "supplierId"), expectedDate: str(f, "expectedDate"), note: str(f, "note"), tags: Object.fromEntries(f.getAll("tag").map(String).filter(Boolean).map((v) => v.split(":") as [string, string])), lines: lines(f) });
    revalidatePath("/purchase");
    if (!str(f, "id")) redirect(`/purchase/${o.id}`);
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  return { ok: true, message: t("Saved.") };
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
  const t = await getT();
  return run(() => confirmPurchaseOrder(s, str(f, "id")), t("Order confirmed."));
}
export async function cancelOrderAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => cancelPurchaseOrder(s, str(f, "id")), t("Order cancelled."));
}
export async function deleteOrderAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => deletePurchaseOrder(s, str(f, "id")), t("Deleted."), "list");
}

export async function createReceiptAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const rows: { orderLineId: string; qty: string; lotCode: string; expiryDate: string }[] = [];
  for (const id of f.getAll("lineId").map(String)) {
    const qty = str(f, `qty:${id}`).trim();
    if (qty && Number(qty) !== 0) rows.push({ orderLineId: id, qty, lotCode: str(f, `lot:${id}`), expiryDate: str(f, `exp:${id}`) });
  }
  return run(() => createReceipt(s, { orderId: str(f, "orderId"), locationId: str(f, "locationId"), lines: rows }), t("Receipt drafted. Validate it when the goods are in."));
}
export async function validateReceiptAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => validateReceipt(s, str(f, "id")), t("Goods received into stock."));
}
export async function deleteReceiptAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteDraftReceipt(s, str(f, "id")), t("Draft receipt deleted."));
}

export async function setVendorPriceAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await setVendorPrice(s, { supplierId: str(f, "supplierId"), productId: str(f, "productId"), minQty: str(f, "minQty") || "1", price: str(f, "price"), leadDays: Number(str(f, "leadDays") || 0) });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/purchase", "layout");
  return { ok: true, message: t("Saved.") };
}

export async function removeVendorPriceAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await removeVendorPrice(s, str(f, "id"));
  revalidatePath("/purchase", "layout");
}

export async function draftSuggestionsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const r = await draftSuggestedOrders(s, { outletId: str(f, "outletId"), supplierIds: f.getAll("supplierIds").map(String) });
    revalidatePath("/purchase", "layout");
    return { ok: true, message: r.orders === 1 ? t("1 draft order created. Review and confirm it under Purchase orders.") : t("{n} draft orders created. Review and confirm them under Purchase orders.", { n: r.orders }) };
  } catch (e) {
    return failure(e);
  }
}

// ---------------------------------------------------------------- requests for quotation

export async function createRfqAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id: string;
  try {
    const productIds = f.getAll("productId").map(String);
    const qtys = f.getAll("qty").map(String);
    const lines = productIds.map((p, i) => ({ productId: p, qty: qtys[i] ?? "" })).filter((l) => l.productId && l.qty.trim());
    id = (await createRfq(s, { note: str(f, "note"), lines, supplierIds: f.getAll("supplierIds").map(String) })).id;
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/purchase", "layout");
  redirect(`/purchase/rfq/${id}`);
}

export async function recordQuoteAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    const prices: Record<string, string> = {};
    for (const [k, v] of f.entries()) if (k.startsWith("price_") && String(v).trim()) prices[k.slice(6)] = String(v).trim();
    await recordQuote(s, str(f, "rfqId"), str(f, "supplierId"), prices);
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/purchase", "layout");
  return { ok: true, message: "Saved." };
}

export async function awardRfqAction(f: FormData): Promise<void> {
  const s = await requireSession();
  const id = str(f, "rfqId");
  try {
    const r = await awardRfq(s, { rfqId: id, supplierId: str(f, "supplierId"), outletId: str(f, "outletId") });
    revalidatePath("/purchase", "layout");
    redirect(`/purchase/${r.orderId}`);
  } catch (e) {
    if (isRedirect(e)) throw e;
    redirect(`/purchase/rfq/${id}?error=${encodeURIComponent(failure(e)?.message ?? "Something went wrong.")}`);
  }
}

export async function cancelRfqAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await cancelRfq(s, str(f, "rfqId"));
  revalidatePath("/purchase", "layout");
  redirect("/purchase/rfq");
}
