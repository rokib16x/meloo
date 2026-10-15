"use server";

import { revalidatePath } from "next/cache";
import { bookAssetPurchase, disposeAsset, registerAsset, runDepreciation } from "@modules/assets/service";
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
  revalidatePath("/assets", "layout");
  revalidatePath("/accounting", "layout");
  return { ok: true, message: ok };
}

export async function registerAssetAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => registerAsset(s, { outletId: str(f, "outletId"), name: str(f, "name"), category: (str(f, "category") || "other") as "other", cost: str(f, "cost"), salvage: str(f, "salvage") || "0", acquiredOn: str(f, "acquiredOn"), lifeMonths: str(f, "lifeMonths") as unknown as number, purchaseJournalId: str(f, "purchaseJournalId") }), t("Asset added."));
}
export async function depreciateAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(async () => {
    const r = await runDepreciation(s, { through: str(f, "through") });
    if (r.entries === 0) throw new Error(t("Nothing to book up to that date."));
  }, t("Depreciation booked."));
}
export async function bookPurchaseAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => bookAssetPurchase(s, str(f, "id"), { journalId: str(f, "journalId") }), t("Purchase booked."));
}
export async function disposeAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => disposeAsset(s, str(f, "id"), { date: str(f, "date"), proceeds: str(f, "proceeds") || "0", journalId: str(f, "journalId") || undefined }), t("Asset disposed."));
}
