"use server";

import { unsubscribe } from "@modules/marketing/service";
import { getT } from "@/i18n/server";
import type { Result } from "../../../ui/result";

export async function unsubscribeAction(_p: Result, f: FormData): Promise<Result> {
  const t = await getT();
  const ok = await unsubscribe(String(f.get("token") ?? ""));
  return ok ? { ok: true, message: t("You are unsubscribed. No more emails from this list.") } : { ok: false, message: t("This link isn't valid any more.") };
}
