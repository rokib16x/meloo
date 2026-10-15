"use server";

import { revalidatePath } from "next/cache";
import { addBarcode, issueGiftCard, setGiftCardActive, adjustLoyalty, assignCustomerList, createPriceList, createPromo, deletePromo, saveLoyaltySetting, setPromoActive, removeBarcode, removePrice, setListActive, setPrice } from "@modules/retail/service";
import { getT } from "@/i18n/server";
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
  const t = await getT();
  return run(() => addBarcode(s, { productId: str(f, "productId"), code: str(f, "code"), packQty: str(f, "packQty") || "1", label: str(f, "label") }), t("Barcode added."));
}
export async function removeBarcodeAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => removeBarcode(s, str(f, "id")), t("Barcode removed."));
}
export async function createListAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => createPriceList(s, { name: str(f, "name"), isDefault: f.get("isDefault") === "on", startsOn: str(f, "startsOn"), endsOn: str(f, "endsOn") }), t("Price list added."));
}
export async function toggleListAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => setListActive(s, str(f, "id"), str(f, "active") === "yes"), t("Saved."));
}
export async function setPriceAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => setPrice(s, { listId: str(f, "listId"), productId: str(f, "productId"), minQty: str(f, "minQty") || "1", price: str(f, "price") }), t("Price saved."));
}
export async function removePriceAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => removePrice(s, str(f, "id")), t("Price removed."));
}
export async function assignListAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => assignCustomerList(s, str(f, "partyId"), str(f, "listId") || null), t("Saved."));
}

export async function createPromoAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => createPromo(s, { name: str(f, "name"), productId: str(f, "productId"), kind: str(f, "kind") === "amount" ? "amount" : "percent", value: str(f, "value"), minQty: str(f, "minQty") || "1", startsOn: str(f, "startsOn"), endsOn: str(f, "endsOn"), code: str(f, "code"), maxUses: str(f, "maxUses") ? Number(str(f, "maxUses")) : undefined }), t("Promotion added."));
}
export async function togglePromoAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await setPromoActive(s, str(f, "id"), str(f, "active") === "yes");
  revalidatePath("/retail", "layout");
}
export async function deletePromoAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await deletePromo(s, str(f, "id"));
  revalidatePath("/retail", "layout");
}
export async function saveLoyaltyAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveLoyaltySetting(s, { enabled: f.get("enabled") === "on", spendPerPoint: str(f, "spendPerPoint"), pointValue: str(f, "pointValue") || "0" }), t("Saved."));
}
export async function adjustLoyaltyAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => adjustLoyalty(s, { partyId: str(f, "partyId"), points: Number(str(f, "points")), reason: str(f, "reason") === "redeem" ? "redeem" : "adjust", note: str(f, "note") }), t("Done."));
}

export async function issueGiftCardAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const c = await issueGiftCard(s, { amount: str(f, "amount"), method: str(f, "method"), outletId: str(f, "outletId"), partyId: str(f, "partyId") });
    revalidatePath("/retail", "layout");
    return { ok: true, message: t("Gift card {code} issued. Write it down now to hand over.", { code: c.code }) };
  } catch (e) {
    return failure(e);
  }
}
export async function toggleGiftCardAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await setGiftCardActive(s, str(f, "id"), str(f, "active") === "yes");
  revalidatePath("/retail", "layout");
}
