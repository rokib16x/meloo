"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addFromContacts, addSubscribers, deleteCampaign, deleteList, removeSubscriber, saveCampaign, saveList, sendCampaign } from "@modules/marketing/service";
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
  revalidatePath("/marketing", "layout");
  return { ok: true, message: ok };
}

export async function saveListAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveList(s, { id: str(f, "id") || undefined, name: str(f, "name") }), t("Saved."));
}
export async function deleteListAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const r = await run(() => deleteList(s, str(f, "id")), t("Deleted."));
  if (r && !r.ok) return r;
  redirect("/marketing/lists");
}
export async function addSubscribersAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const r = await addSubscribers(s, str(f, "id"), str(f, "emails"));
    revalidatePath("/marketing", "layout");
    return { ok: true, message: t("Added {a}, already there {b}, skipped {c}.", { a: r.added, b: r.already, c: r.skipped }) };
  } catch (e) {
    return failure(e);
  }
}
export async function addContactsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const role = str(f, "role");
    const r = await addFromContacts(s, str(f, "id"), role === "customer" || role === "supplier" ? role : "all");
    revalidatePath("/marketing", "layout");
    return { ok: true, message: t("Added {n} contacts.", { n: r.added }) };
  } catch (e) {
    return failure(e);
  }
}
export async function removeSubscriberAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => removeSubscriber(s, str(f, "subscriberId")), t("Removed."));
}
export async function saveCampaignAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  let id = "";
  const r = await run(async () => { id = await saveCampaign(s, { id: str(f, "id") || undefined, name: str(f, "name"), subject: str(f, "subject"), body: str(f, "body"), listId: str(f, "listId") }); }, t("Saved."));
  if (r && !r.ok) return r;
  if (!str(f, "id")) redirect(`/marketing/${id}`);
  return r;
}
export async function sendCampaignAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const r = await sendCampaign(s, str(f, "id"), process.env.MELOO_BASE_URL ?? "http://localhost:3001");
    revalidatePath("/marketing", "layout");
    return { ok: true, message: t("Queued {n} emails.", { n: r.queued }) };
  } catch (e) {
    return failure(e);
  }
}
export async function deleteCampaignAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const r = await run(() => deleteCampaign(s, str(f, "id")), t("Deleted."));
  if (r && !r.ok) return r;
  redirect("/marketing");
}
