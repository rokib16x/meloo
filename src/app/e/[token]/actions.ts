"use server";

import { headers } from "next/headers";
import { registerForEvent } from "@modules/events/service";
import { getT } from "@/i18n/server";
import { addressFrom } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { failure, type Result } from "../../ui/result";

export async function registerAction(_p: Result, f: FormData): Promise<Result> {
  const t = await getT();
  const v = await rateLimit(rateKey("event-register", addressFrom(await headers())), { limit: 15, windowSec: 10 * 60 });
  if (!v.ok) return { ok: false, message: t("Too many attempts from here. Try again later.") };
  try {
    const r = await registerForEvent(String(f.get("token") ?? ""), { name: String(f.get("name") ?? ""), email: String(f.get("email") ?? "") });
    return { ok: true, message: t("You are registered. Your ticket code is {code}. We also emailed it to you.", { code: r.ticket }) };
  } catch (e) {
    return failure(e);
  }
}
