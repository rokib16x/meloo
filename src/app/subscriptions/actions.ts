"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { deleteCloseReason, saveCloseReason, billSubscriptionNow, closeSubscription, createSubscription, deletePlan, deleteSubscription, pauseSubscription, resumeSubscription, savePlan, startSubscription, updateSubscription, type SubscriptionInput } from "@modules/subscriptions/service";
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
  revalidatePath("/subscriptions", "layout");
  return { ok: true, message: ok };
}

/** The form has a few blank rows; rows with no description are skipped. */
function readLines(f: FormData): SubscriptionInput["lines"] {
  const d = f.getAll("lineDescription").map(String);
  const q = f.getAll("lineQty").map(String);
  const p = f.getAll("linePrice").map(String);
  const x = f.getAll("lineTax").map(String);
  return d.flatMap((desc, i) => (desc.trim() ? [{ description: desc, qty: q[i] || "1", unitPrice: p[i] || "0", taxRate: x[i] || "0" }] : []));
}
const head = (f: FormData) => ({ customerId: str(f, "customerId"), planId: str(f, "planId"), startDate: str(f, "startDate"), endDate: str(f, "endDate"), autoPost: f.get("autoPost") === "on", termsDays: Number(str(f, "termsDays") || 0), lines: readLines(f) });

export async function createSubscriptionAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  try {
    id = (await createSubscription(s, head(f))).id;
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/subscriptions", "layout");
  redirect(`/subscriptions/${id}`);
}
export async function saveSubscriptionAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const h = head(f);
  const draft = f.get("draft") === "1";
  return run(() => updateSubscription(s, str(f, "id"), draft ? h : { endDate: h.endDate, autoPost: h.autoPost, termsDays: h.termsDays, lines: h.lines }), t("Saved."));
}
export async function startAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => startSubscription(s, str(f, "id")), t("Billing has started."));
}
export async function pauseAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => pauseSubscription(s, str(f, "id")), t("Paused."));
}
export async function resumeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => resumeSubscription(s, str(f, "id")), t("Billing carries on."));
}
export async function closeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => closeSubscription(s, str(f, "id"), { reasonId: str(f, "reasonId"), detail: str(f, "reason") }), t("Closed."));
}
export async function billNowAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => billSubscriptionNow(s, str(f, "id")), t("Invoice drafted."));
}
export async function deleteSubscriptionAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const r = await run(() => deleteSubscription(s, str(f, "id")), "");
  if (r && !r.ok) return r;
  redirect("/subscriptions");
}
export async function savePlanAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const unit = str(f, "intervalUnit");
  return run(() => savePlan(s, { id: str(f, "id") || undefined, name: str(f, "name"), intervalCount: Number(str(f, "intervalCount") || 1), intervalUnit: (["week", "month", "year"].includes(unit) ? unit : "month") as "month", isActive: f.get("isActive") === "on" || !str(f, "id") }), t("Saved."));
}
export async function deletePlanAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deletePlan(s, str(f, "id")), t("Deleted."));
}

export async function saveCloseReasonAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveCloseReason(s, { id: str(f, "id") || undefined, name: str(f, "name"), isActive: str(f, "id") ? f.get("isActive") === "on" : true }), t("Saved."));
}
export async function deleteCloseReasonAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteCloseReason(s, str(f, "id")), t("Deleted."));
}
