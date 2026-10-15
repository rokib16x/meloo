"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { applyCount, cancelCount, saveCounts, startCount } from "@modules/inventory/counts";
import { adjustStock, createLocation, issueSerials, issueStock, receiveSerials, receiveStock, removeReorderPoint, renameLocation, reverseMove, setReorderPoint, transferStock } from "@modules/inventory/service";
import { requireSession } from "@/platform/auth/next";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const done = (message: string): Result => {
  revalidatePath("/inventory", "layout");
  return { ok: true, message };
};

export async function receiveAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    await receiveStock(s, { productId: str(f, "productId"), toLocationId: str(f, "locationId"), qty: str(f, "qty"), unitCost: str(f, "unitCost") || undefined, lotCode: str(f, "lotCode") || undefined, expiryDate: str(f, "expiryDate") });
  } catch (e) {
    return failure(e);
  }
  return done("Stock received.");
}

export async function issueAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    const moves = await issueStock(s, { productId: str(f, "productId"), fromLocationId: str(f, "locationId"), qty: str(f, "qty"), strategy: str(f, "strategy") === "fifo" ? "fifo" : "fefo" });
    return done(`Issued from ${moves.length} batch${moves.length === 1 ? "" : "es"}.`);
  } catch (e) {
    return failure(e);
  }
}

export async function transferAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    await transferStock(s, { productId: str(f, "productId"), fromLocationId: str(f, "locationId"), toLocationId: str(f, "toLocationId"), qty: str(f, "qty") });
  } catch (e) {
    return failure(e);
  }
  return done("Stock moved.");
}

export async function adjustAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    const m = await adjustStock(s, { productId: str(f, "productId"), locationId: str(f, "locationId"), lotId: str(f, "lotId") || null, countedQty: str(f, "qty") });
    return done(m ? "Count saved; the difference was booked." : "Nothing to correct: the count matches.");
  } catch (e) {
    return failure(e);
  }
}

export async function reverseAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    await reverseMove(s, str(f, "id"));
  } catch (e) {
    return failure(e);
  }
  return done("Reversed.");
}

export async function addLocationAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    await createLocation(s, { outletId: str(f, "outletId"), name: str(f, "name"), ownerPartyId: str(f, "ownerPartyId") || null });
  } catch (e) {
    return failure(e);
  }
  return done("Location added.");
}

export async function toggleLocationAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    await renameLocation(s, str(f, "id"), { isActive: f.get("active") === "yes" });
  } catch (e) {
    return failure(e);
  }
  return done("Saved.");
}

export async function setReorderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    await setReorderPoint(s, { productId: str(f, "productId"), minQty: str(f, "minQty"), reorderQty: str(f, "reorderQty") || "0" });
  } catch (e) {
    return failure(e);
  }
  return done("Saved.");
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
  const id = str(f, "id");
  try {
    const entries: { lineId?: string; productId?: string; counted: string }[] = [];
    for (const [k, v] of f.entries()) if (k.startsWith("line_")) entries.push({ lineId: k.slice(5), counted: String(v).trim() });
    if (str(f, "newProductId") && str(f, "newCounted").trim()) entries.push({ productId: str(f, "newProductId"), counted: str(f, "newCounted").trim() });
    await saveCounts(s, id, entries);
    if (str(f, "apply") === "yes") {
      const r = await applyCount(s, id);
      revalidatePath("/inventory", "layout");
      return { ok: true, message: `Applied. ${r.adjusted} adjustment${r.adjusted === 1 ? "" : "s"} made.` };
    }
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/inventory", "layout");
  return { ok: true, message: "Counts saved." };
}

export async function cancelCountAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await cancelCount(s, str(f, "id"));
  revalidatePath("/inventory", "layout");
  redirect("/inventory/counts");
}

export async function receiveSerialsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    const r = await receiveSerials(s, { productId: str(f, "productId"), toLocationId: str(f, "locationId"), serials: str(f, "serials").split(/[\r\n,]+/), unitCost: str(f, "unitCost") || undefined });
    return done(`${r.received} unit${r.received === 1 ? "" : "s"} received.`);
  } catch (e) {
    return failure(e);
  }
}

export async function issueSerialsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    const r = await issueSerials(s, { productId: str(f, "productId"), locationId: str(f, "locationId"), serials: str(f, "serials").split(/[\r\n,]+/) });
    return done(`${r.issued} unit${r.issued === 1 ? "" : "s"} taken out.`);
  } catch (e) {
    return failure(e);
  }
}
