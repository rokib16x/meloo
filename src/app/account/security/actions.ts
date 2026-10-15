"use server";

import { revalidatePath } from "next/cache";
import { currentSession } from "@/platform/auth/next";
import { confirmEnrollment, disableTwoFactor, regenerateRecoveryCodes, startEnrollment, type Enrollment } from "@/platform/auth/twofactor";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { waitPhrase } from "@/i18n";
import { getT } from "@/i18n/server";

async function user() {
  const s = await currentSession();
  if (!s) throw new Error("Not signed in.");
  return s;
}

/** Sensitive steps here need the current code, so a few wrong guesses per hour are all anyone gets. */
async function limited(userId: string): Promise<string | null> {
  const t = await getT();
  const v = await rateLimit(rateKey("2fa-manage", userId), { limit: 10, windowSec: 60 * 60 });
  return v.ok ? null : t("Too many attempts. Try again in {wait}.", { wait: waitPhrase(t, v.retryAfterSec) });
}

export async function startAction(): Promise<{ ok: true; enrollment: Enrollment } | { ok: false; message: string }> {
  const s = await user();
  try {
    return { ok: true, enrollment: await startEnrollment(s) };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function confirmAction(code: string): Promise<{ ok: true; recoveryCodes: string[] } | { ok: false; message: string }> {
  const s = await user();
  const l = await limited(s.userId);
  if (l) return { ok: false, message: l };
  const r = await confirmEnrollment(s, code);
  if (!r.ok) return { ok: false, message: (await getT())("That code didn't match. Wait for the next one and try again.") };
  revalidatePath("/account/security");
  return r;
}

export async function disableAction(password: string, code: string): Promise<{ ok: boolean; message: string }> {
  const s = await user();
  const l = await limited(s.userId);
  if (l) return { ok: false, message: l };
  const ok = await disableTwoFactor(s, password, code);
  revalidatePath("/account/security");
  const t = await getT();
  return ok ? { ok: true, message: t("Two-factor sign-in is off.") } : { ok: false, message: t("The password or code was wrong.") };
}

export async function regenerateAction(code: string): Promise<{ ok: true; recoveryCodes: string[] } | { ok: false; message: string }> {
  const s = await user();
  const l = await limited(s.userId);
  if (l) return { ok: false, message: l };
  const codes = await regenerateRecoveryCodes(s, code);
  revalidatePath("/account/security");
  return codes ? { ok: true, recoveryCodes: codes } : { ok: false, message: (await getT())("That code didn't work.") };
}
