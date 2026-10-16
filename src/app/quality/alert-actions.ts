"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAlert, deleteAlert, setAlertStage, updateAlert, type AlertStage } from "@modules/quality/alerts";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

async function run(work: () => Promise<unknown>, ok: string, to?: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/quality", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

export async function createAlertAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  let id = "";
  const r = await run(async () => { id = (await createAlert(s, { title: str(f, "title"), description: str(f, "description"), productId: str(f, "productId"), lotCode: str(f, "lotCode"), priority: Number(str(f, "priority") || 1), assignedTo: str(f, "assignedTo") })).id; }, t("Saved."));
  if (r && !r.ok) return r;
  redirect(`/quality/alerts/${id}`);
}
export async function updateAlertAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateAlert(s, str(f, "id"), {
    title: str(f, "title"), description: str(f, "description"), lotCode: str(f, "lotCode"), priority: Number(str(f, "priority") || 1), assignedTo: str(f, "assignedTo"),
    rootCause: str(f, "rootCause"), correctiveAction: str(f, "correctiveAction"), preventiveAction: str(f, "preventiveAction"),
  }), t("Saved."));
}
export async function setAlertStageAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setAlertStage(s, str(f, "id"), str(f, "stage") as AlertStage), t("Saved."));
}
export async function deleteAlertAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteAlert(s, str(f, "id")), t("Deleted."), "/quality/alerts");
}
