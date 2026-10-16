"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cancelOrder, confirmOrder, createBom, createOrder, deleteBom, deleteOrder, produceOrder, setBomActive, unbuildOrder, updateBom } from "@modules/manufacturing/service";
import { deleteWorkCenter, finishWorkOrder, saveByProducts, saveOperations, saveWorkCenter, startWorkOrder } from "@modules/manufacturing/routing";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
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
  revalidatePath("/manufacturing", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

function parts(f: FormData) {
  try {
    return (JSON.parse(str(f, "parts")) as { productId: string; qty: string }[]).map((p) => ({ productId: p.productId, qty: p.qty }));
  } catch {
    return [];
  }
}

export async function createBomAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  const r = await run(async () => { id = (await createBom(s, { productId: str(f, "productId"), name: str(f, "name"), qtyProduced: str(f, "qtyProduced") || "1", note: str(f, "note"), lines: parts(f) })).id; }, "");
  if (r && !r.ok) return r;
  redirect(`/manufacturing/boms/${id}`);
}
export async function saveBomAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateBom(s, str(f, "id"), { name: str(f, "name"), qtyProduced: str(f, "qtyProduced") || undefined, note: str(f, "note"), lines: parts(f) }), t("Saved."));
}
export async function toggleBomAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setBomActive(s, str(f, "id"), str(f, "active") === "yes"), t("Saved."));
}
export async function deleteBomAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteBom(s, str(f, "id")), t("Deleted."), "/manufacturing/boms");
}
export async function createOrderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  const r = await run(async () => { id = (await createOrder(s, { bomId: str(f, "bomId"), qty: str(f, "qty"), locationId: str(f, "locationId"), scheduledDate: str(f, "scheduledDate"), deadline: str(f, "deadline"), note: str(f, "note") })).id; }, "");
  if (r && !r.ok) return r;
  redirect(`/manufacturing/orders/${id}`);
}
export async function confirmOrderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => confirmOrder(s, str(f, "id")), t("Order confirmed."));
}
export async function produceOrderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => produceOrder(s, str(f, "id"), { lotCode: str(f, "lotCode") || undefined, expiryDate: str(f, "expiryDate") || undefined }), t("Made. Stock is updated."));
}
export async function unbuildOrderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => unbuildOrder(s, str(f, "id")), t("Taken apart. The parts are back on the shelf."));
}
export async function cancelOrderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => cancelOrder(s, str(f, "id")), t("Order cancelled."));
}
export async function deleteOrderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteOrder(s, str(f, "id")), t("Deleted."), "/manufacturing");
}

export async function saveWorkCenterAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveWorkCenter(s, { id: str(f, "id") || undefined, name: str(f, "name"), code: str(f, "code"), costPerHour: str(f, "costPerHour") || "0", ...(f.has("isActiveField") ? { isActive: f.get("isActive") === "on" } : {}) }), t("Saved."));
}
export async function deleteWorkCenterAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteWorkCenter(s, str(f, "id")), t("Deleted."));
}
export async function saveOperationsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const names = f.getAll("opName").map(String);
  const centers = f.getAll("opCenter").map(String);
  const minutes = f.getAll("opMinutes").map(String);
  const ops = names.map((name, i) => ({ name: name.trim(), workCenterId: centers[i] ?? "", minutes: (minutes[i] ?? "").trim() })).filter((o) => o.name || o.minutes);
  return run(() => saveOperations(s, str(f, "id"), ops), t("Saved."));
}
export async function startWorkOrderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => startWorkOrder(s, str(f, "id")), t("Started."));
}
export async function finishWorkOrderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => finishWorkOrder(s, str(f, "id"), str(f, "minutes")), t("Finished."));
}

export async function saveByProductsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const ids = f.getAll("bpProduct").map(String);
  const qtys = f.getAll("bpQty").map(String);
  const shares = f.getAll("bpShare").map(String);
  const rows = ids.map((productId, i) => ({ productId, qty: (qtys[i] ?? "").trim(), costSharePct: (shares[i] ?? "").trim() || undefined })).filter((r) => r.productId && r.qty);
  return run(() => saveByProducts(s, str(f, "id"), rows), t("Saved."));
}
