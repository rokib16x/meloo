"use server";

import { redirect } from "next/navigation";
import { clearSessionCookie, sessionToken, setSessionCookie } from "@/platform/auth/next";
import { login, logout } from "@/platform/auth/session";
import { checkLoginRate, clearLoginRate, minutes } from "@/platform/security/ratelimit";
import { clientAddress } from "@/platform/security/client-address";

export type LoginState = { error?: string } | undefined;

export async function loginAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  const company = String(form.get("company") ?? "");
  const email = String(form.get("email") ?? "");
  const password = String(form.get("password") ?? "");
  if (company && email && password) {
    const verdict = await checkLoginRate(await clientAddress(), company, email);
    if (!verdict.ok) return { error: `Too many attempts. Try again in ${minutes(verdict.retryAfterSec)}.` };
  }
  const result = company && email && password ? await login(company, email, password) : null;
  if (result) await clearLoginRate(company, email);
  if (!result) return { error: "We couldn't sign you in. Check the company, email and password, then try again." };
  await setSessionCookie(result.token, result.expiresAt);
  redirect("/");
}

export async function logoutAction(): Promise<void> {
  await logout(await sessionToken());
  await clearSessionCookie();
  redirect("/login");
}
