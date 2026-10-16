"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { applyCount, cancelCount, saveCounts, startCount } from "@modules/inventory/counts";
import { adjustStock, createLocation, issueSerials, issueStock, receiveSerials, receiveStock, removeReorderPoint, renameLocation, reverseMove, setReorderPoint, transferStock } from "@modules/inventory/service";
import { getT } from "@/i18n/server";
import { addPutawayRule, deletePutawayRule } from "@modules/inventory/putaway";
import { requireSession } from "@/platform/auth/next";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const done = (message: string): Result => {
  revalidatePath("/inventory", "layout");
  return { ok: true, message };
};

export async function receiveAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await receiveStock(s, { productId: str(f, "productId"), toLocationId: str(f, "locationId"), qty: str(f, "qty"), unitCost: str(f, "unitCost") || undefined, lotCode: str(f, "lotCode") || undefined, expiryDate: str(f, "expiryDate") });
  } catch (e) {
    return failure(e);
  }
  return done(t("Stock received."));
}

export async function issueAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const moves = await issueStock(s, { productId: str(f, "productId"), fromLocationId: str(f, "locationId"), qty: str(f, "qty"), strategy: str(f, "strategy") === "fifo" ? "fifo" : "fefo" });
    return done(moves.length === 1 ? t("Issued from 1 batch.") : t("Issued from {n} batches.", { n: moves.length }));
  } catch (e) {
    return failure(e);
  }
}

export async function transferAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await transferStock(s, { productId: str(f, "productId"), fromLocationId: str(f, "locationId"), toLocationId: str(f, "toLocationId"), qty: str(f, "qty") });
  } catch (e) {
    return failure(e);
  }
  return done(t("Stock moved."));
}

export async function adjustAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const m = await adjustStock(s, { productId: str(f, "productId"), locationId: str(f, "locationId"), lotId: str(f, "lotId") || null, countedQty: str(f, "qty") });
    return done(m ? t("Count saved; the difference was booked.") : t("Nothing to correct: the count matches."));
  } catch (e) {
    return failure(e);
  }
}

export async function reverseAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await reverseMove(s, str(f, "id"));
  } catch (e) {
    return failure(e);
  }
  return done(t("Reversed."));
}

export async function addLocationAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await createLocation(s, { outletId: str(f, "outletId"), name: str(f, "name"), ownerPartyId: str(f, "ownerPartyId") || null });
  } catch (e) {
    return failure(e);
  }
  return done(t("Location added."));
}

export async function toggleLocationAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await renameLocation(s, str(f, "id"), { isActive: f.get("active") === "yes" });
  } catch (e) {
    return failure(e);
  }
  return done(t("Saved."));
}

export async function setReorderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await setReorderPoint(s, { productId: str(f, "productId"), minQty: str(f, "minQty"), reorderQty: str(f, "reorderQty") || "0" });
  } catch (e) {
    return failure(e);
  }
  return done(t("Saved."));
}

export async function removeReorderAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await removeReorderPoint(s, str(f, "productId"));
  revalidatePath("/inventory", "layout");
}

// ---------------------------------------------------------------- stock counts

export async function startCountAction(f: FormData): Promise<void> {
  const s = await requireSession();
  const c = await startCount(s, { locationId: str(f, "locationId") });
  revalidatePath("/inventory", "layout");
  redirect(`/inventory/counts/${c.id}`);
}

export async function saveCountsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const id = str(f, "id");
  try {
    const entries: { lineId?: string; productId?: string; counted: string }[] = [];
    for (const [k, v] of f.entries()) if (k.startsWith("line_")) entries.push({ lineId: k.slice(5), counted: String(v).trim() });
    if (str(f, "newProductId") && str(f, "newCounted").trim()) entries.push({ productId: str(f, "newProductId"), counted: str(f, "newCounted").trim() });
    await saveCounts(s, id, entries);
    if (str(f, "apply") === "yes") {
      const r = await applyCount(s, id);
      revalidatePath("/inventory", "layout");
      return { ok: true, message: r.adjusted === 1 ? t("Applied. 1 adjustment made.") : t("Applied. {n} adjustments made.", { n: r.adjusted }) };
    }
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/inventory", "layout");
  return { ok: true, message: t("Counts saved.") };
}

export async function cancelCountAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await cancelCount(s, str(f, "id"));
  revalidatePath("/inventory", "layout");
  redirect("/inventory/counts");
}

export async function receiveSerialsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const r = await receiveSerials(s, { productId: str(f, "productId"), toLocationId: str(f, "locationId"), serials: str(f, "serials").split(/[\r\n,]+/), unitCost: str(f, "unitCost") || undefined });
    return done(r.received === 1 ? t("1 unit received.") : t("{n} units received.", { n: r.received }));
  } catch (e) {
    return failure(e);
  }
}

export async function issueSerialsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const r = await issueSerials(s, { productId: str(f, "productId"), locationId: str(f, "locationId"), serials: str(f, "serials").split(/[\r\n,]+/) });
    return done(r.issued === 1 ? t("1 unit taken out.") : t("{n} units taken out.", { n: r.issued }));
  } catch (e) {
    return failure(e);
  }
}

export async function addPutawayAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const target = str(f, "target");
  try {
    await addPutawayRule(s, { fromLocationId: str(f, "fromLocationId"), toLocationId: str(f, "toLocationId"), productId: target.startsWith("p:") ? target.slice(2) : "", categoryId: target.startsWith("c:") ? target.slice(2) : "" });
  } catch (e) {
    return failure(e);
  }
  return done(t("Saved."));
}

export async function deletePutawayAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await deletePutawayRule(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/inventory", "layout");
}
