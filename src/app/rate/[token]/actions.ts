"use server";

import { headers } from "next/headers";
import { submitRating } from "@modules/helpdesk/ratings";
import { getT } from "@/i18n/server";
import { addressFrom } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { failure, type Result } from "../../ui/result";

export async function rateAction(_p: Result, f: FormData): Promise<Result> {
  const t = await getT();
  const v = await rateLimit(rateKey("rate-submit", addressFrom(await headers())), { limit: 20, windowSec: 10 * 60 });
  if (!v.ok) return { ok: false, message: t("Too many attempts from here. Try again later.") };
  try {
    await submitRating(String(f.get("token") ?? ""), { stars: Number(f.get("stars")), comment: String(f.get("comment") ?? "") });
  } catch (e) {
    return failure(e);
  }
  return { ok: true, message: t("Thank you for your feedback.") };
}
