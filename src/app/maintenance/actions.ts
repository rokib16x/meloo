"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createRequest, deleteEquipment, deletePlan, moveRequest, saveEquipment, savePlan, type Stage } from "@modules/maintenance/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

async function run(work: () => Promise<unknown>, ok: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/maintenance", "layout");
  return { ok: true, message: ok };
}

export async function createRequestAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => createRequest(s, { equipmentId: str(f, "equipmentId"), title: str(f, "title"), description: str(f, "description"), priority: str(f, "priority") || 1, scheduledFor: str(f, "scheduledFor"), assigneeId: str(f, "assigneeId") }), t("Request raised."));
}
export async function moveRequestAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => moveRequest(s, str(f, "id"), str(f, "stage") as Stage, str(f, "hours")), t("Saved."));
}
export async function saveEquipmentAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  let id = "";
  const r = await run(async () => { id = (await saveEquipment(s, { id: str(f, "id") || undefined, name: str(f, "name"), serial: str(f, "serial"), category: str(f, "category"), place: str(f, "place"), responsibleId: str(f, "responsibleId"), purchasedOn: str(f, "purchasedOn"), warrantyUntil: str(f, "warrantyUntil"), ...(f.has("id") ? { isActive: f.get("isActive") === "on" } : {}) })).id; }, t("Saved."));
  if (r && !r.ok) return r;
  if (!str(f, "id")) redirect(`/maintenance/equipment/${id}`);
  return r;
}
export async function deleteEquipmentAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const r = await run(() => deleteEquipment(s, str(f, "id")), t("Deleted."));
  if (r && !r.ok) return r;
  redirect("/maintenance/equipment");
}
export async function savePlanAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => savePlan(s, { id: str(f, "planId") || undefined, equipmentId: str(f, "id"), title: str(f, "title"), everyDays: str(f, "everyDays"), nextDue: str(f, "nextDue"), ...(f.has("planId") ? { isActive: f.get("isActive") === "on" } : {}) }), t("Saved."));
}
export async function deletePlanAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deletePlan(s, str(f, "planId")), t("Deleted."));
}
