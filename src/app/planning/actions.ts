"use server";

import { revalidatePath } from "next/cache";
import { applyTemplate, deleteTemplate, saveTemplate, claimOpenShift, copyWeek, createShifts, deleteRole, deleteSlot, publishSlots, releaseShift, saveRole, updateSlot } from "@modules/planning/service";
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
// The schedule shows times in UTC, so a time typed without a zone is read as UTC too (not the server's own zone).
const iso = (v: string) => (v ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${v.length === 16 ? `${v}:00` : v}Z`).toISOString() : "");

const shiftFields = (f: FormData) => ({
  employeeId: str(f, "employeeId"), roleId: str(f, "roleId"), startsAt: iso(str(f, "startsAt")), endsAt: iso(str(f, "endsAt")), note: str(f, "note"),
  allowRelease: f.get("allowRelease") === "on",
});

/** Add a shift; with "repeat" ticked, the same shift every N days or weeks up to a last day. */
export async function createSlotAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const repeat = f.get("repeat") === "on" ? { every: Number(str(f, "every") || 1), unit: (str(f, "unit") === "day" ? "day" : "week") as "day" | "week", until: str(f, "until") } : null;
  try {
    const r = await createShifts(s, { ...shiftFields(f), repeat });
    revalidatePath("/planning", "layout");
    if (!repeat) return { ok: true, message: t("Saved.") };
    return { ok: true, message: t("{made} shifts made, {skipped} skipped because of clashes or time off.", { made: r.made, skipped: r.skipped }) };
  } catch (e) {
    return failure(e);
  }
}
export async function updateSlotAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateSlot(s, str(f, "id"), shiftFields(f)), t("Saved. Publish again so staff see the change."));
}
export async function deleteSlotAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteSlot(s, str(f, "id"), { following: str(f, "following") === "1" }), t("Deleted."));
}
export async function releaseShiftAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => releaseShift(s, str(f, "id")), t("Given back. It is an open shift now."));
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
  const color = f.has("color") ? (str(f, "color") === "" ? null : Number(str(f, "color"))) : undefined;
  return run(() => saveRole(s, { id: str(f, "id") || undefined, name: str(f, "name"), isActive: str(f, "id") ? f.get("isActive") === "on" : true, color }), t("Saved."));
}
export async function deleteRoleAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteRole(s, str(f, "id")), t("Deleted."));
}

export async function saveTemplateAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveTemplate(s, { id: str(f, "id") || undefined, name: str(f, "name"), roleId: str(f, "roleId"), startTime: str(f, "startTime"), endTime: str(f, "endTime"), note: str(f, "note"), isActive: str(f, "id") ? f.get("isActive") === "on" : true }), t("Saved."));
}
export async function deleteTemplateAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteTemplate(s, str(f, "id")), t("Deleted."));
}
export async function applyTemplateAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const r = await applyTemplate(s, { templateId: str(f, "templateId"), employeeId: str(f, "employeeId"), from: str(f, "from"), to: str(f, "to"), weekdays: f.getAll("weekday").map(Number) });
    revalidatePath("/planning", "layout");
    return { ok: true, message: t("{made} shifts made, {skipped} skipped because of clashes or time off.", { made: r.made, skipped: r.skipped }) };
  } catch (e) {
    return failure(e);
  }
}
