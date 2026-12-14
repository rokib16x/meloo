"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { disconnectGoogle } from "@modules/appointments/google";
import {
  addClosing, cancelBooking, confirmBooking, deleteClosing, deleteQuestion, deleteType, saveQuestion, saveType, setTypeActive, type ApptType,
} from "@modules/appointments/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { runBulk } from "../ui/bulk";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const num = (f: FormData, k: string) => str(f, k) as unknown as number;

async function run(work: () => Promise<unknown>, ok: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/appointments", "layout");
  return { ok: true, message: ok };
}

/** Weekly hours arrive as fields h-<weekday>-<n>-start and -end; empty pairs are skipped. Staff arrive as one staffIds field per person. */
export async function saveTypeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const hours: { weekday: number; start: string; end: string }[] = [];
  for (let d = 0; d < 7; d++) for (let n = 0; n < 2; n++) {
    const start = str(f, `h-${d}-${n}-start`);
    const end = str(f, `h-${d}-${n}-end`);
    if (start || end) hours.push({ weekday: d, start, end });
  }
  const id = str(f, "id");
  const full = f.get("full") === "1";
  let saved: ApptType;
  try {
    saved = await saveType(s, {
      id: id || undefined, name: str(f, "name"), slug: str(f, "slug"), description: str(f, "description"), location: str(f, "location"),
      staffId: str(f, "staffId") || undefined, staffIds: f.getAll("staffIds").map(String).filter(Boolean),
      durationMinutes: num(f, "durationMinutes"), bufferMinutes: num(f, "bufferMinutes") || undefined, minNoticeHours: num(f, "minNoticeHours") || undefined,
      maxDaysAhead: num(f, "maxDaysAhead") || undefined, minCancelHours: num(f, "minCancelHours") || undefined, timezone: str(f, "timezone") || undefined,
      addMeet: f.get("addMeet") === "on", isActive: id ? f.get("isActive") === "on" : true,
      assign: (str(f, "assign") || "auto") as "auto" | "visitor", autoConfirm: full ? f.get("autoConfirm") === "on" : true,
      intro: str(f, "intro"), confirmation: str(f, "confirmation"),
      // The quick "New" dialog has no hours: start with weekdays nine to five so the page works at once.
      hours: full ? hours : [0, 1, 2, 3, 4].map((weekday) => ({ weekday, start: "09:00", end: "17:00" })),
    });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/appointments", "layout");
  if (!id) redirect(`/appointments/${saved.id}`);
  return { ok: true, message: t("Saved.") };
}
export async function setTypeActiveAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const on = str(f, "active") === "1";
  return run(() => setTypeActive(s, str(f, "id"), on), on ? t("Published.") : t("Unpublished."));
}
export async function deleteTypeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    await deleteType(s, str(f, "id"));
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/appointments", "layout");
  redirect("/appointments");
}

export async function saveQuestionAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveQuestion(s, { id: str(f, "id") || undefined, typeId: str(f, "typeId"), label: str(f, "label"), kind: (str(f, "kind") || "char") as "char", options: str(f, "options"), required: f.get("required") === "on" }), t("Saved."));
}
export async function deleteQuestionAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteQuestion(s, str(f, "id")), t("Deleted."));
}

export async function confirmBookingAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => confirmBooking(s, str(f, "id")), t("Confirmed. We emailed the customer."));
}
export async function cancelBookingAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => cancelBooking(s, str(f, "id")), t("Cancelled."));
}

export async function confirmBookingsBulk(ids: string[]): Promise<Result> {
  const s = await requireSession();
  const r = await runBulk(ids, (id) => confirmBooking(s, id));
  revalidatePath("/appointments", "layout");
  return r;
}
export async function cancelBookingsBulk(ids: string[]): Promise<Result> {
  const s = await requireSession();
  const r = await runBulk(ids, (id) => cancelBooking(s, id));
  revalidatePath("/appointments", "layout");
  return r;
}

export async function addClosingAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => addClosing(s, { dateFrom: str(f, "dateFrom"), dateTo: str(f, "dateTo"), reason: str(f, "reason") }), t("Saved."));
}
export async function deleteClosingAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteClosing(s, str(f, "id")), t("Deleted."));
}

export async function disconnectGoogleAction(_p: Result, _f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => disconnectGoogle(s), t("Disconnected."));
}
