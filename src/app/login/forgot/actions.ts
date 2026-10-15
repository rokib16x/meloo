"use server";

import { requestPasswordReset } from "@/platform/auth/reset";
import { getT } from "@/i18n/server";
import { waitPhrase } from "@/i18n";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { clientAddress } from "@/platform/security/client-address";

export type ForgotState = { error?: string; sent?: boolean } | undefined;

export async function forgotAction(_p: ForgotState, form: FormData): Promise<ForgotState> {
  const t = await getT();
  const company = String(form.get("company") ?? "").trim();
  const email = String(form.get("email") ?? "").trim();
  if (!company || !email) return { error: t("Enter your company and email.") };
  // Limits stop someone using this form to fill an inbox or to probe for accounts.
  const byAddress = await rateLimit(rateKey("reset-ip", await clientAddress()), { limit: 10, windowSec: 60 * 60 });
  const byAccount = await rateLimit(rateKey("reset-acct", company, email), { limit: 3, windowSec: 60 * 60 });
  if (!byAddress.ok || !byAccount.ok) return { error: t("Too many requests. Try again in {wait}.", { wait: waitPhrase(t, Math.max(byAddress.retryAfterSec, byAccount.retryAfterSec)) }) };
  try {
    await requestPasswordReset(company, email);
  } catch (e) {
    console.error(e);
    return { error: t("We couldn't send the link right now. Try again later.") };
  }
  return { sent: true }; // the same answer whether or not the account exists
}
