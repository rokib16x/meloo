"use server";

import { redirect } from "next/navigation";
import { getT } from "@/i18n/server";
import { setSessionCookie } from "@/platform/auth/next";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { confirmSignup, SLUG_CHECK_PER_ADDRESS, slugAvailable, slugProblem, startSignup } from "@/platform/signup";
import { waitPhrase } from "@/i18n";

export type SignupState = { error?: string; id?: string; email?: string; devCode?: string; gone?: boolean } | undefined;

const text = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function startSignupAction(_p: SignupState, f: FormData): Promise<SignupState> {
  const t = await getT();
  if (text(f, "password") !== text(f, "again")) return { error: t("The two passwords don't match.") };
  const r = await startSignup(
    {
      name: text(f, "name"), company: text(f, "company"), slug: text(f, "slug"), email: text(f, "email"), password: text(f, "password"),
      country: text(f, "country"), language: text(f, "language") as "en" | "bn", size: text(f, "size") as never, interest: text(f, "interest") as never,
      bundle: text(f, "bundle") || undefined, demo: f.get("demo") === "on", apps: f.getAll("app").map(String),
    },
    await clientAddress(),
  );
  if (!r.ok) return { error: t(r.error) };
  return { id: r.id, email: text(f, "email").trim().toLowerCase(), devCode: r.devCode };
}

export async function confirmSignupAction(prev: SignupState, f: FormData): Promise<SignupState> {
  const t = await getT();
  const id = text(f, "id");
  const r = await confirmSignup(id, text(f, "code"), await clientAddress());
  if (!r.ok) return { ...prev, id, error: t(r.error), gone: r.gone };
  await setSessionCookie(r.login.token, r.login.expiresAt);
  redirect(r.bundle ? `/apps/bundles?done=${encodeURIComponent(r.bundle)}` : "/");
}

/** Is this company code free? Asked while the person types, so limited per address. */
export async function checkSlugAction(slug: string): Promise<{ ok: boolean; message: string }> {
  const t = await getT();
  const v = await rateLimit(rateKey("slug-check", await clientAddress()), SLUG_CHECK_PER_ADDRESS);
  if (!v.ok) return { ok: false, message: t("Too many checks. Try again in {wait}.", { wait: waitPhrase(t, v.retryAfterSec) }) };
  const problem = slugProblem(slug);
  if (problem) return { ok: false, message: t(problem) };
  return (await slugAvailable(slug)) ? { ok: true, message: t("Available") } : { ok: false, message: t("That company code is taken. Choose another.") };
}
