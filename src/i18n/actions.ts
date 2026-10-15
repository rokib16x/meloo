"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { currentSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { isLocale, LOCALE_COOKIE } from "./index";

/** Switch language: remembered in a cookie (works before sign-in) and on the person's account (follows them across devices). */
export async function setLocaleAction(locale: string): Promise<void> {
  if (!isLocale(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
  const s = await currentSession();
  if (s) await withTenant(s.tenantId, (tx) => tx.query("UPDATE app_user SET locale = $2 WHERE id = $1", [s.userId, locale]));
  revalidatePath("/", "layout");
}
