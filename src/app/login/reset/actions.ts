"use server";

import { redirect } from "next/navigation";
import { getT } from "@/i18n/server";
import { completePasswordReset } from "@/platform/auth/reset";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { clientAddress } from "@/platform/security/client-address";

export type ResetState = { error?: string } | undefined;

export async function resetAction(_p: ResetState, form: FormData): Promise<ResetState> {
  const t = await getT();
  const token = String(form.get("token") ?? "");
  const password = String(form.get("password") ?? "");
  if (password !== String(form.get("again") ?? "")) return { error: t("The two passwords don't match.") };
  const v = await rateLimit(rateKey("reset-use", await clientAddress()), { limit: 20, windowSec: 60 * 60 });
  if (!v.ok) return { error: t("Too many attempts. Try again later.") };
  const r = await completePasswordReset(token, password);
  if (r === "invalid") return { error: t("This link has expired or was already used. Ask for a new one.") };
  if (r !== "ok") return { error: r };
  redirect("/login?reset=1");
}
