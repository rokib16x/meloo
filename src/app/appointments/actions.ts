"use server";

import { revalidatePath } from "next/cache";
import { disconnectGoogle } from "@modules/appointments/google";
import { cancelBooking, deleteType, saveType } from "@modules/appointments/service";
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
  revalidatePath("/appointments", "layout");
  return { ok: true, message: ok };
}

/** Weekly hours arrive as fields h-<weekday>-<n>-start and -end; empty pairs are skipped. */
export async function saveTypeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const hours: { weekday: number; start: string; end: string }[] = [];
  for (let d = 0; d < 7; d++) for (let n = 0; n < 2; n++) {
    const start = str(f, `h-${d}-${n}-start`);
    const end = str(f, `h-${d}-${n}-end`);
    if (start || end) hours.push({ weekday: d, start, end });
  }
  return run(() => saveType(s, {
    id: str(f, "id") || undefined, name: str(f, "name"), slug: str(f, "slug"), description: str(f, "description"), location: str(f, "location"), staffId: str(f, "staffId"),
    durationMinutes: str(f, "durationMinutes") as unknown as number, bufferMinutes: str(f, "bufferMinutes") as unknown as number, minNoticeHours: str(f, "minNoticeHours") as unknown as number,
    maxDaysAhead: str(f, "maxDaysAhead") as unknown as number, timezone: str(f, "timezone") || undefined, addMeet: f.get("addMeet") === "on", isActive: str(f, "id") ? f.get("isActive") === "on" : true, hours,
  }), t("Saved."));
}
export async function deleteTypeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteType(s, str(f, "id")), t("Deleted."));
}
export async function cancelBookingAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => cancelBooking(s, str(f, "id")), t("Cancelled."));
}

export async function disconnectGoogleAction(_p: Result, _f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => disconnectGoogle(s), t("Disconnected."));
}
