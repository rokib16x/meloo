"use server";

import { headers } from "next/headers";
import { sendContactMessage } from "@modules/website/service";
import { getT } from "@/i18n/server";
import { findTenantId } from "@/platform/tenants";
import { addressFrom } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { failure, type Result } from "../../../ui/result";

export async function contactAction(_p: Result, f: FormData): Promise<Result> {
  const t = await getT();
  const v = await rateLimit(rateKey("site-contact", addressFrom(await headers())), { limit: 5, windowSec: 10 * 60 });
  if (!v.ok) return { ok: false, message: t("Too many messages from here. Try again later.") };
  // A hidden field real visitors leave empty: a robot that fills in everything is quietly thanked and ignored.
  if (String(f.get("website") ?? "") !== "") return { ok: true, message: t("Thank you. We got your message.") };
  const tenantId = await findTenantId(String(f.get("company") ?? ""));
  if (!tenantId) return { ok: false, message: t("This site isn't available.") };
  try {
    await sendContactMessage(tenantId, { name: String(f.get("name") ?? ""), email: String(f.get("email") ?? ""), message: String(f.get("message") ?? "") });
  } catch (e) {
    return failure(e);
  }
  return { ok: true, message: t("Thank you. We got your message.") };
}
