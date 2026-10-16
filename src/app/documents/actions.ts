"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createDocument, deleteDocument, deleteFolder, restoreDocument, saveFolder, setTrashDays, trashDocument, updateDocument } from "@modules/documents/service";
import { revokeShare, shareDocument } from "@modules/documents/share";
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
  revalidatePath("/documents", "layout");
  return { ok: true, message: ok };
}
const fields = (f: FormData) => ({ name: str(f, "name"), folderId: str(f, "folderId"), description: str(f, "description"), tags: str(f, "tags") });

export async function createDocumentAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  try {
    id = (await createDocument(s, fields(f))).id;
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/documents", "layout");
  redirect(`/documents/${id}`);
}
export async function saveDocumentAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateDocument(s, str(f, "id"), fields(f)), t("Saved."));
}
export async function trashDocumentAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const r = await run(() => trashDocument(s, str(f, "id")), "");
  if (r && !r.ok) return r;
  redirect("/documents");
}
export async function restoreDocumentAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => restoreDocument(s, str(f, "id")), t("Restored."));
}
export async function deleteDocumentAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteDocument(s, str(f, "id")), t("Deleted."));
}
export async function saveFolderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveFolder(s, { id: str(f, "id") || undefined, name: str(f, "name"), parentId: str(f, "parentId") }), t("Saved."));
}
export async function deleteFolderAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteFolder(s, str(f, "id")), t("Deleted."));
}
export async function setTrashDaysAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setTrashDays(s, Number(str(f, "days"))), t("Saved."));
}

export async function shareDocumentAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const r = await shareDocument(s, str(f, "id"), { days: str(f, "days") || 7, maxDownloads: str(f, "maxDownloads") });
    revalidatePath("/documents", "layout");
    return { ok: true, message: t("Link (valid {days} days, shown once): {url}", { days: r.days, url: `${(process.env.MELOO_BASE_URL ?? "http://localhost:3001").replace(/\/+$/, "")}${r.path}` }) };
  } catch (e) {
    return failure(e);
  }
}
export async function revokeShareAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => revokeShare(s, str(f, "shareId")), t("Link switched off."));
}
