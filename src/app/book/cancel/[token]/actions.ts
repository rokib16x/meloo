"use server";

import { headers } from "next/headers";
import { cancelWithToken } from "@modules/appointments/service";
import { getT } from "@/i18n/server";
import { addressFrom } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { failure, type Result } from "../../../ui/result";

export async function cancelAction(_p: Result, f: FormData): Promise<Result> {
  const t = await getT();
  const v = await rateLimit(rateKey("book-cancel", addressFrom(await headers())), { limit: 10, windowSec: 10 * 60 });
  if (!v.ok) return { ok: false, message: t("Too many attempts from here. Try again later.") };
  try {
    await cancelWithToken(String(f.get("token") ?? ""));
  } catch (e) {
    return failure(e);
  }
  return { ok: true, message: t("Your appointment is cancelled.") };
}
