"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createArticle, deleteArticle, setPublished, toggleFavourite, updateArticle } from "@modules/knowledge/service";
import { restoreRevision } from "@modules/knowledge/revisions";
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
  revalidatePath("/knowledge", "layout");
  return { ok: true, message: ok };
}
const fields = (f: FormData) => ({ title: str(f, "title"), body: str(f, "body"), parentId: str(f, "parentId") });

export async function createArticleAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  try {
    id = (await createArticle(s, fields(f))).id;
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/knowledge", "layout");
  redirect(`/knowledge/${id}`);
}
export async function saveArticleAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateArticle(s, str(f, "id"), fields(f)), t("Saved."));
}
export async function publishAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setPublished(s, str(f, "id"), str(f, "publish") === "1"), t("Saved."));
}
export async function favouriteAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await toggleFavourite(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/knowledge", "layout");
}
export async function deleteArticleAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const r = await run(() => deleteArticle(s, str(f, "id")), "");
  if (r && !r.ok) return r;
  redirect("/knowledge");
}

export async function restoreRevisionAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => restoreRevision(s, str(f, "id"), str(f, "revisionId")), t("Version restored."));
}
