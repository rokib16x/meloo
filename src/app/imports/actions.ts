"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { billLandedCost, deleteDraftLandedCost, openLc, postLandedCost, saveLandedCost, settleLc } from "@modules/landed_cost/service";
import { getT } from "@/i18n/server";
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
  revalidatePath("/imports", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

export async function openLcAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(
    () => openLc(s, { outletId: str(f, "outletId"), lcNo: str(f, "lcNo"), purchaseOrderId: str(f, "purchaseOrderId"), bankName: str(f, "bankName"), openedOn: str(f, "openedOn"), lcAmount: str(f, "lcAmount"), marginAmount: str(f, "marginAmount") || "0", chargesAmount: str(f, "chargesAmount") || "0", journalId: str(f, "journalId"), note: str(f, "note") }),
    t("LC opened."),
    "/imports",
  );
}
export async function settleLcAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => settleLc(s, str(f, "id")), t("LC settled."));
}

export async function saveCostAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  let id = str(f, "id");
  const kinds = f.getAll("kind").map(String);
  const labels = f.getAll("label").map(String);
  const amounts = f.getAll("amount").map(String);
  const lines = kinds.map((kind, i) => ({ kind: kind as "duty", label: labels[i] ?? "", amount: amounts[i] ?? "" })).filter((l) => l.amount.trim());
  const r = await run(async () => {
    const c = await saveLandedCost(s, {
      id,
      outletId: str(f, "outletId"),
      costDate: str(f, "costDate"),
      description: str(f, "description"),
      method: str(f, "method") === "qty" ? "qty" : "value",
      lcId: str(f, "lcId"),
      includeLcCharges: f.get("includeLcCharges") === "yes",
      receiptIds: f.getAll("receiptId").map(String),
      lines,
    });
    id = c.id;
  }, t("Draft saved."));
  if (r && !r.ok) return r;
  if (!str(f, "id")) redirect(`/imports/costs/${id}`);
  return r;
}
export async function postCostAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => postLandedCost(s, str(f, "id")), t("Spread onto the goods and booked."));
}
export async function deleteCostAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteDraftLandedCost(s, str(f, "id")), t("Deleted."), "/imports/costs");
}
export async function billCostAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  let to = "";
  const r = await run(async () => {
    to = `/billing/${(await billLandedCost(s, str(f, "id"), { supplierId: str(f, "supplierId"), supplierRef: str(f, "supplierRef") || undefined })).id}`;
  }, t("Bill drafted."));
  if (r && !r.ok) return r;
  redirect(to);
}
