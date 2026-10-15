"use server";

import { revalidatePath } from "next/cache";
import { addBarcode, assignCustomerList, createPriceList, removeBarcode, removePrice, setListActive, setPrice } from "@modules/retail/service";
import { requireSession } from "@/platform/auth/next";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

async function run(work: () => Promise<unknown>, ok: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/retail", "layout");
  return { ok: true, message: ok };
}

export async function addBarcodeAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => addBarcode(s, { productId: str(f, "productId"), code: str(f, "code"), packQty: str(f, "packQty") || "1", label: str(f, "label") }), "Barcode added.");
}
export async function removeBarcodeAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => removeBarcode(s, str(f, "id")), "Barcode removed.");
}
export async function createListAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => createPriceList(s, { name: str(f, "name"), isDefault: f.get("isDefault") === "on", startsOn: str(f, "startsOn"), endsOn: str(f, "endsOn") }), "Price list added.");
}
export async function toggleListAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => setListActive(s, str(f, "id"), str(f, "active") === "yes"), "Saved.");
}
export async function setPriceAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => setPrice(s, { listId: str(f, "listId"), productId: str(f, "productId"), minQty: str(f, "minQty") || "1", price: str(f, "price") }), "Price saved.");
}
export async function removePriceAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => removePrice(s, str(f, "id")), "Price removed.");
}
export async function assignListAction(_p: Result, f: FormData) {
  const s = await requireSession();
  return run(() => assignCustomerList(s, str(f, "partyId"), str(f, "listId") || null), "Saved.");
}
