"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cancelRegistration, checkIn, createEvent, deleteEvent, setRegistrationOpen, updateEvent } from "@modules/events/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");
const utc = (v: string) => (v ? (v.length === 16 ? `${v}:00.000Z` : v) : "");
const fields = (f: FormData) => ({ name: str(f, "name"), startsAt: utc(str(f, "startsAt")), endsAt: utc(str(f, "endsAt") || str(f, "startsAt")), location: str(f, "location"), description: str(f, "description"), capacity: str(f, "capacity") });

async function run(work: () => Promise<unknown>, ok: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/events", "layout");
  return { ok: true, message: ok };
}

export async function createEventAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  const r = await run(async () => { id = (await createEvent(s, fields(f))).id; }, "");
  if (r && !r.ok) return r;
  redirect(`/events/${id}`);
}
export async function updateEventAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateEvent(s, str(f, "id"), fields(f)), t("Saved."));
}
export async function openRegistrationAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setRegistrationOpen(s, str(f, "id"), str(f, "open") === "yes"), t("Saved."));
}
export async function deleteEventAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const r = await run(() => deleteEvent(s, str(f, "id")), t("Deleted."));
  if (r && !r.ok) return r;
  redirect("/events");
}
export async function checkInAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const r = await checkIn(s, str(f, "id"), str(f, "code"));
    revalidatePath("/events", "layout");
    return { ok: true, message: t("{name} is checked in.", { name: r.name }) };
  } catch (e) {
    return failure(e);
  }
}
export async function cancelRegistrationAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => cancelRegistration(s, str(f, "registrationId")), t("Registration cancelled."));
}
