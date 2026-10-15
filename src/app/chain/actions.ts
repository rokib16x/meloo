"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { generateRoyaltyInvoice } from "@modules/chain_billing/service";
import { applyPricePush, assignMenu, cancelPricePush, createGroup, createMenu, createPricePush, setGroupMembers, setMenuItems, setOutletTerms } from "@modules/chain/service";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const all = (f: FormData, k: string) => f.getAll(k).map(String).filter(Boolean);
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

async function run(work: () => Promise<unknown>, ok: string, to?: () => string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/chain", "layout");
  revalidatePath("/pos", "layout");
  if (to) redirect(to());
  return { ok: true, message: ok };
}

export async function termsAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => setOutletTerms(s, { outletId: str(f, "outletId"), ownership: str(f, "ownership") as "company", franchiseeId: str(f, "franchiseeId"), royaltyPct: str(f, "royaltyPct") || "0", marketingPct: str(f, "marketingPct") || "0", openedOn: str(f, "openedOn") }), t("Saved."));
}
export async function groupAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(async () => { const g = await createGroup(s, { name: str(f, "name") }); await setGroupMembers(s, g.id, all(f, "outletIds")); }, t("Group added."));
}
export async function pushDraftAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  let id = "";
  const lines = [0, 1, 2, 3, 4, 5].map((i) => ({ productId: str(f, `p${i}`), price: str(f, `price${i}`) })).filter((l) => l.productId && l.price);
  return run(async () => { id = (await createPricePush(s, { name: str(f, "name"), effectiveFrom: str(f, "effectiveFrom"), outletIds: all(f, "outletIds"), groupIds: all(f, "groupIds"), allOutlets: f.get("allOutlets") === "on", lines })).id; }, t("Draft saved."), () => `/chain/prices/${id}`);
}
export async function applyPushAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => applyPricePush(s, str(f, "id")), t("Pushed."));
}
export async function cancelPushAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => cancelPricePush(s, str(f, "id")), t("Cancelled."));
}
export async function menuAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(async () => { const m = await createMenu(s, { name: str(f, "name"), productIds: all(f, "productIds") }); const outlets = all(f, "outletIds"); if (outlets.length) await assignMenu(s, m.id, outlets); }, t("Menu saved."));
}
export async function menuItemsAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(async () => { await setMenuItems(s, str(f, "id"), all(f, "productIds")); await assignMenu(s, str(f, "id"), all(f, "outletIds")); }, t("Menu updated."));
}
export async function royaltyAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  let id = "";
  return run(async () => { id = (await generateRoyaltyInvoice(s, { franchiseeId: str(f, "franchiseeId"), from: str(f, "from"), to: str(f, "to") })).id; }, t("Invoice drafted."), () => `/billing/${id}`);
}
