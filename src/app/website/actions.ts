"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { deletePage, deletePost, markMessageHandled, savePage, savePost, saveSettings } from "@modules/website/service";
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
  revalidatePath("/website", "layout");
  return { ok: true, message: ok };
}

export async function saveSettingsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveSettings(s, { siteTitle: str(f, "siteTitle"), contactEmail: str(f, "contactEmail"), isLive: f.get("isLive") === "on", contactDestination: (str(f, "contactDestination") || undefined) as "lead" | undefined }), t("Saved."));
}
export async function savePageAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  let id = "";
  const r = await run(async () => { id = (await savePage(s, { id: str(f, "id") || undefined, title: str(f, "title"), slug: str(f, "slug"), body: str(f, "body"), isPublished: f.get("isPublished") === "on", inMenu: f.get("inMenu") === "on", seq: str(f, "seq") || 10 })).id; }, t("Saved."));
  if (r && !r.ok) return r;
  if (!str(f, "id")) redirect(`/website/pages/${id}`);
  return r;
}
export async function deletePageAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const r = await run(() => deletePage(s, str(f, "id")), t("Deleted."));
  if (r && !r.ok) return r;
  redirect("/website");
}
export async function savePostAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  let id = "";
  const r = await run(async () => { id = (await savePost(s, { id: str(f, "id") || undefined, title: str(f, "title"), slug: str(f, "slug"), summary: str(f, "summary"), body: str(f, "body"), publish: f.get("publish") === "on" })).id; }, t("Saved."));
  if (r && !r.ok) return r;
  if (!str(f, "id")) redirect(`/website/posts/${id}`);
  return r;
}
export async function deletePostAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const r = await run(() => deletePost(s, str(f, "id")), t("Deleted."));
  if (r && !r.ok) return r;
  redirect("/website/posts");
}
export async function handleMessageAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => markMessageHandled(s, str(f, "id"), str(f, "handled") === "yes"), t("Saved."));
}
