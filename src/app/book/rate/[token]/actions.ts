"use server";

import { headers } from "next/headers";
import { rateWithToken } from "@modules/appointments/service";
import { getT } from "@/i18n/server";
import { addressFrom } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { failure, type Result } from "../../../ui/result";

export async function rateAction(_p: Result, f: FormData): Promise<Result> {
  const t = await getT();
  const v = await rateLimit(rateKey("book-rate", addressFrom(await headers())), { limit: 10, windowSec: 10 * 60 });
  if (!v.ok) return { ok: false, message: t("Too many attempts from here. Try again later.") };
  try {
    await rateWithToken(String(f.get("token") ?? ""), Number(f.get("rating")), String(f.get("note") ?? ""));
  } catch (e) {
    return failure(e);
  }
  return { ok: true, message: t("Thank you for your rating.") };
}
