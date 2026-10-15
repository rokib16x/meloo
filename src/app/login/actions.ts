"use server";

import { redirect } from "next/navigation";
import { clearSessionCookie, sessionToken, setSessionCookie } from "@/platform/auth/next";
import { beginLogin, completeSecondFactor, logout } from "@/platform/auth/session";
import { checkLoginRate, clearLoginRate, minutes, rateKey, rateLimit } from "@/platform/security/ratelimit";
import { clientAddress } from "@/platform/security/client-address";

export type LoginState = { error?: string; challenge?: string } | undefined;

export async function loginAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  const company = String(form.get("company") ?? "");
  const email = String(form.get("email") ?? "");
  const password = String(form.get("password") ?? "");
  if (company && email && password) {
    const verdict = await checkLoginRate(await clientAddress(), company, email);
    if (!verdict.ok) return { error: `Too many attempts. Try again in ${minutes(verdict.retryAfterSec)}.` };
  }
  const result = company && email && password ? await beginLogin(company, email, password) : null;
  if (result?.kind === "second_factor") return { challenge: result.challenge };
  if (result) await clearLoginRate(company, email);
  if (!result) return { error: "We couldn't sign you in. Check the company, email and password, then try again." };
  await setSessionCookie(result.login.token, result.login.expiresAt);
  redirect("/");
}

/** The second step: the six-digit code from the authenticator app, or a recovery code. */
export async function secondFactorAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  const challenge = String(form.get("challenge") ?? "");
  const code = String(form.get("code") ?? "");
  const verdict = await rateLimit(rateKey("login-2fa-ip", await clientAddress()), { limit: 30, windowSec: 10 * 60 });
  if (!verdict.ok) return { challenge, error: `Too many attempts. Try again in ${minutes(verdict.retryAfterSec)}.` };
  const login = await completeSecondFactor(challenge, code);
  if (!login) return { challenge, error: "That code didn't work. Check the code and try again." };
  await setSessionCookie(login.token, login.expiresAt);
  redirect("/");
}

export async function logoutAction(): Promise<void> {
  await logout(await sessionToken());
  await clearSessionCookie();
  redirect("/login");
}
