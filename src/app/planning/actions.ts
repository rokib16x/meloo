"use server";

import { revalidatePath } from "next/cache";
import { claimOpenShift, copyWeek, createSlot, deleteRole, deleteSlot, publishSlots, saveRole } from "@modules/planning/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

async function run(work: () => Promise<unknown>, ok: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/planning", "layout");
  return { ok: true, message: ok };
}
const iso = (v: string) => (v ? new Date(v).toISOString() : "");

export async function createSlotAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => createSlot(s, { employeeId: str(f, "employeeId"), roleId: str(f, "roleId"), startsAt: iso(str(f, "startsAt")), endsAt: iso(str(f, "endsAt")), note: str(f, "note") }), t("Saved."));
}
export async function deleteSlotAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await deleteSlot(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/planning", "layout");
}
export async function claimSlotAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => claimOpenShift(s, str(f, "id")), t("The shift is yours."));
}
export async function publishWeekAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(async () => { const n = await publishSlots(s, str(f, "from"), str(f, "to")); if (n === 0) throw new Error("x"); }, t("Published.")).then((r) => (r && !r.ok ? { ok: true, message: t("Nothing new to publish.") } : r));
}
export async function copyWeekAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const r = await copyWeek(s, str(f, "from"), str(f, "to"));
    revalidatePath("/planning", "layout");
    return { ok: true, message: t("{made} copied, {skipped} skipped because of clashes.", { made: r.made, skipped: r.skipped }) };
  } catch (e) {
    return failure(e);
  }
}
export async function saveRoleAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveRole(s, { id: str(f, "id") || undefined, name: str(f, "name"), isActive: str(f, "id") ? f.get("isActive") === "on" : true }), t("Saved."));
}
export async function deleteRoleAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteRole(s, str(f, "id")), t("Deleted."));
}
