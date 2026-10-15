"use server";

import { revalidatePath } from "next/cache";
import { acceptSharedQuote } from "@modules/sales/share";
import { getT } from "@/i18n/server";
import { UserError } from "@/platform/errors";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import type { Result } from "../../ui/result";

export async function acceptQuoteAction(_p: Result, f: FormData): Promise<Result> {
  const token = String(f.get("token") ?? "");
  const t = await getT();
  const from = await clientAddress();
  const v = await rateLimit(rateKey("quote-accept", from), { limit: 20, windowSec: 600 });
  if (!v.ok) return { ok: false, message: t("Too many tries. Please wait a few minutes.") };
  try {
    await acceptSharedQuote(token, { name: String(f.get("name") ?? ""), chosenLineIds: f.getAll("extra").map(String), from });
  } catch (e) {
    if (e instanceof UserError) return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath(`/q/${token}`);
  return { ok: true, message: t("Thank you. Your acceptance has been recorded.") };
}
