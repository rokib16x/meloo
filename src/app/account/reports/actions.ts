"use server";

import { revalidatePath } from "next/cache";
import { subscribe, unsubscribe } from "@modules/base/reports";
import { requireSession } from "@/platform/auth/next";
import { failure, type Result } from "../../ui/result";
import { getT } from "@/i18n/server";

export async function subscribeAction(_p: Result, f: FormData): Promise<Result> {
  const t = await getT();
  const s = await requireSession();
  try {
    await subscribe(s, { report: String(f.get("report") ?? ""), frequency: String(f.get("frequency") ?? "") });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/account/reports");
  return { ok: true, message: t("You will get it by email.") };
}

export async function unsubscribeAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await unsubscribe(s, String(f.get("report") ?? ""));
  revalidatePath("/account/reports");
}
