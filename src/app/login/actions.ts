"use server";

import { redirect } from "next/navigation";
import { clearSessionCookie, sessionToken, setSessionCookie } from "@/platform/auth/next";
import { login, logout } from "@/platform/auth/session";

export type LoginState = { error?: string } | undefined;

export async function loginAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  const company = String(form.get("company") ?? "");
  const email = String(form.get("email") ?? "");
  const password = String(form.get("password") ?? "");
  const result = company && email && password ? await login(company, email, password) : null;
  if (!result) return { error: "We couldn't sign you in. Check the company, email and password, then try again." };
  await setSessionCookie(result.token, result.expiresAt);
  redirect("/");
}

export async function logoutAction(): Promise<void> {
  await logout(await sessionToken());
  await clearSessionCookie();
  redirect("/login");
}
