"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { busyPeople, createEvent, deleteEvent, respond, updateEvent, type Attendance } from "@modules/calendar/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");
/** The form's date and time are read as the same clock the calendar shows. */
const utc = (v: string) => (v ? (v.length === 16 ? `${v}:00.000Z` : v.length === 10 ? `${v}T00:00:00.000Z` : v) : "");

function fields(f: FormData) {
  const allDay = f.get("allDay") === "on";
  const start = str(f, "startsAt");
  const end = str(f, "endsAt") || start;
  return {
    title: str(f, "title"), allDay, startsAt: utc(allDay ? start.slice(0, 10) : start), endsAt: utc(allDay ? end.slice(0, 10) : end),
    location: str(f, "location"), description: str(f, "description"), visibility: str(f, "visibility") === "private" ? ("private" as const) : ("everyone" as const),
    attendeeIds: f.getAll("attendeeIds").map(String),
    reminderMinutes: str(f, "reminderMinutes"),
  };
}

export async function createEventAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  try {
    const d = fields(f);
    const every = str(f, "repeat");
    const repeat = every ? { every: every as "daily", until: str(f, "repeatUntil"), count: str(f, "repeatCount") } : undefined;
    id = (await createEvent(s, { ...d, entity: str(f, "entity"), recordId: str(f, "recordId"), repeat })).id;
    const busy = await busyPeople(s, d.attendeeIds, d.startsAt, d.endsAt, id).catch(() => []);
    revalidatePath("/calendar", "layout");
    redirect(`/calendar/${id}${busy.length ? `?busy=${encodeURIComponent(busy.map((b) => b.name).join(", "))}` : ""}`);
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
}

export async function updateEventAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await updateEvent(s, str(f, "id"), fields(f), str(f, "scope") === "following" ? "following" : "one");
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/calendar", "layout");
  return { ok: true, message: t("Saved.") };
}

export async function deleteEventAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  try {
    await deleteEvent(s, str(f, "id"), str(f, "scope") === "following" ? "following" : "one");
    revalidatePath("/calendar", "layout");
    redirect("/calendar");
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
}

export async function respondAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await respond(s, str(f, "id"), str(f, "status") as Exclude<Attendance, "invited">);
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/calendar", "layout");
  return { ok: true, message: t("Saved.") };
}
