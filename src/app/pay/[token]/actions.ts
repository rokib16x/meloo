"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { startPayment } from "@modules/payments_online/service";
import { getT } from "@/i18n/server";
import { addressFrom } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { UserError } from "@/platform/errors";

/** The customer chose a way to pay: record the attempt and send them to the payment service. */
export async function payAction(f: FormData): Promise<void> {
  const token = String(f.get("token") ?? "");
  const h = await headers();
  const v = await rateLimit(rateKey("pay-start", addressFrom(h)), { limit: 20, windowSec: 10 * 60 });
  if (!v.ok) redirect(`/pay/${token}?error=${encodeURIComponent((await getT())("Too many attempts from here. Try again later."))}`);
  const base = process.env.MELOO_BASE_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3001"}`;
  let to: string;
  try {
    to = (await startPayment(token, String(f.get("provider") ?? ""), base)).redirectUrl;
  } catch (e) {
    redirect(`/pay/${token}?error=${encodeURIComponent(e instanceof UserError ? e.message : (await getT())("Something went wrong. Nothing was changed."))}`);
  }
  redirect(to);
}
