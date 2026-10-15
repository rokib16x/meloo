"use server";

import { redirect } from "next/navigation";
import { clearSessionCookie, currentSession } from "@/platform/auth/next";
import { changeOwnPassword } from "@/platform/auth/session";
import type { Result } from "../../ui/result";

export async function changePasswordAction(_p: Result, form: FormData): Promise<Result> {
  const s = await currentSession();
  if (!s) redirect("/login");
  const next = String(form.get("next") ?? "");
  if (next !== String(form.get("confirm") ?? "")) return { ok: false, message: "The two new passwords don't match." };
  const r = await changeOwnPassword(s, String(form.get("current") ?? ""), next);
  if (r === "wrong_password") return { ok: false, message: "Your current password isn't right." };
  if (r !== "ok") return { ok: false, message: r };
  // Every session ended, including this one: sign in again with the new password.
  await clearSessionCookie();
  redirect("/login");
}
