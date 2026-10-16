"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSurvey, deleteSurvey, saveQuestions, setSurveyOpen, updateSurvey } from "@modules/surveys/service";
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
  revalidatePath("/surveys", "layout");
  return { ok: true, message: ok };
}

export async function createSurveyAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  const r = await run(async () => { id = (await createSurvey(s, { title: str(f, "title"), description: str(f, "description") })).id; }, "");
  if (r && !r.ok) return r;
  redirect(`/surveys/${id}`);
}
export async function updateSurveyAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateSurvey(s, str(f, "id"), { title: str(f, "title"), description: str(f, "description") }), t("Saved."));
}
export async function openSurveyAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setSurveyOpen(s, str(f, "id"), str(f, "open") === "yes"), t("Saved."));
}
export async function deleteSurveyAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const r = await run(() => deleteSurvey(s, str(f, "id")), t("Deleted."));
  if (r && !r.ok) return r;
  redirect("/surveys");
}
export async function saveQuestionsAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const texts = f.getAll("qText").map(String);
  const kinds = f.getAll("qKind").map(String);
  const options = f.getAll("qOptions").map(String);
  const required = new Set(f.getAll("qRequired").map(String));
  const qs = texts.map((text, i) => ({ text: text.trim(), kind: (kinds[i] || "text") as "text", options: (options[i] ?? "").split("\n").map((x) => x.trim()).filter(Boolean), required: required.has(String(i)) })).filter((q) => q.text);
  return run(() => saveQuestions(s, str(f, "id"), qs), t("Saved."));
}
