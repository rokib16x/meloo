"use server";

import { revalidatePath } from "next/cache";
import { saveSettings, setPublished } from "@modules/shop/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function saveShopSettingsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await saveSettings(s, {
      isOpen: f.get("isOpen") === "on", sellerId: str(f, "sellerId"), outletId: str(f, "outletId"), taxRate: str(f, "taxRate") || "0", deliveryFee: str(f, "deliveryFee") || "0",
      deliveryProductId: str(f, "deliveryProductId"), minOrder: str(f, "minOrder") || "0", payOnDelivery: f.get("payOnDelivery") === "on", blockOutOfStock: f.get("blockOutOfStock") === "on", intro: str(f, "intro"),
    });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/shop", "layout");
  return { ok: true, message: t("Saved.") };
}

export async function publishAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await setPublished(s, str(f, "productId"), str(f, "on") === "1", { headline: str(f, "headline"), description: str(f, "description") });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/shop", "layout");
  return { ok: true, message: t("Saved.") };
}
