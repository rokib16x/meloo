"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { disconnectGoogle } from "@modules/appointments/google";
import { headers } from "next/headers";
import {
  addClosing, bookForCustomer, cancelBooking, confirmBooking, createOneOffLink, createShareLink, deleteClosing, deleteQuestion, deleteShareLink, deleteType, saveQuestion, saveResource, saveType,
  setResourceActive, setTypeActive, type ApptType,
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
  const slots: { start: string; end: string }[] = [];
  for (let n = 0; n < 200; n++) {
    if (!f.has(`slot-${n}-start`)) break;
    const start = str(f, `slot-${n}-start`);
    const end = str(f, `slot-${n}-end`);
    if (start || end) slots.push({ start, end });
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
      ...(full ? {
        schedule: (str(f, "schedule") || "weekly") as "weekly" | "custom", dateFrom: str(f, "dateFrom"), dateTo: str(f, "dateTo"), slots,
        bookOn: (str(f, "bookOn") || "staff") as "staff" | "resources", resourceIds: f.getAll("resourceIds").map(String).filter(Boolean), manageCapacity: f.get("manageCapacity") === "on",
        confirmOverPct: str(f, "confirmOverPct") as unknown as number, maxGuests: num(f, "maxGuests") || undefined, reminderHours: str(f, "reminderHours") as unknown as number,
        askRating: f.get("askRating") === "on", createLead: f.get("createLead") === "on",
      } : {}),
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

export async function saveResourceAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveResource(s, { id: str(f, "id") || undefined, name: str(f, "name"), capacity: num(f, "capacity") }), t("Saved."));
}
export async function setResourceActiveAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const on = str(f, "active") === "1";
  return run(() => setResourceActive(s, str(f, "id"), on), on ? t("Restored.") : t("Archived."));
}

export async function createShareLinkAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await createShareLink(s, str(f, "typeId"), str(f, "staffId") || null);
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/appointments", "layout");
  redirect("/appointments/links");
  return { ok: true, message: t("Link made.") };
}
/** A one-off link: rows of chosen times arrive as slot-<n>-start / slot-<n>-end. */
export async function createOneOffLinkAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const slots: { start: string; end: string }[] = [];
  for (let n = 0; n < 20; n++) {
    const start = str(f, `slot-${n}-start`);
    const end = str(f, `slot-${n}-end`);
    if (start || end) slots.push({ start, end });
  }
  return run(() => createOneOffLink(s, { typeId: str(f, "typeId"), staffId: str(f, "staffId") || undefined, slots }), t("Link made. Copy it from the list."));
}
export async function deleteShareLinkAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteShareLink(s, str(f, "id")), t("Deleted."));
}

/** Staff book for a customer; questions arrive as q-<question id>. */
export async function bookForCustomerAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const h = await headers();
  const base = process.env.MELOO_BASE_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3001"}`;
  const answers: Record<string, string[]> = {};
  for (const [k] of f.entries()) if (k.startsWith("q-")) answers[k.slice(2)] = f.getAll(k).map(String).slice(0, 30);
  let id: string;
  try {
    id = (await bookForCustomer(s, str(f, "typeId"), {
      startsAt: str(f, "startsAt"), name: str(f, "name"), email: str(f, "email"), phone: str(f, "phone"), note: str(f, "note"),
      staffId: str(f, "staffId"), answers, guests: str(f, "guests"), seats: num(f, "seats") || undefined,
    }, base)).id;
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/appointments", "layout");
  redirect(`/appointments/bookings?booked=${id}`);
  return { ok: true, message: t("Booked.") };
}
