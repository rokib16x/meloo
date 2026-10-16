"use server";

import { revalidatePath } from "next/cache";
import { catalogue } from "@modules/index";
import { getT } from "@/i18n/server";
import { requireSession } from "@/platform/auth/next";
import { addNote, completeActivity, scheduleActivity } from "@/platform/records/chatter";
import { failure, type Result } from "../result";

export async function logNoteAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const s = await requireSession();
  try {
    await addNote(s, catalogue, { entity: String(form.get("entity") ?? ""), recordId: String(form.get("recordId") ?? ""), body: String(form.get("body") ?? "") });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/", "layout");
  return { ok: true, message: t("Note added.") };
}

export async function scheduleActivityAction(_p: Result, form: FormData): Promise<Result> {
  const t = await getT();
  const s = await requireSession();
  try {
    await scheduleActivity(s, catalogue, {
      entity: String(form.get("entity") ?? ""), recordId: String(form.get("recordId") ?? ""), kind: String(form.get("kind") ?? ""),
      summary: String(form.get("summary") ?? ""), dueOn: String(form.get("dueOn") ?? ""),
    });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/", "layout");
  return { ok: true, message: t("Activity planned.") };
}

export async function completeActivityAction(form: FormData): Promise<void> {
  const s = await requireSession();
  await completeActivity(s, String(form.get("id") ?? "")).catch(() => undefined);
  revalidatePath("/", "layout");
}
