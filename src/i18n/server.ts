import { cookies, headers } from "next/headers";
import { currentSession } from "@/platform/auth/next";
import { withTenant } from "@/platform/db/tx";
import { LOCALE_COOKIE, resolveLocale, translator, type Locale, type Translate } from "./index";

/** The language for this request. */
export async function getLocale(): Promise<Locale> {
  const [jar, h, session] = await Promise.all([cookies(), headers(), currentSession()]);
  const user = session ? ((await withTenant(session.tenantId, async (tx) => (await tx.query("SELECT locale FROM app_user WHERE id = $1", [session.userId])).rows[0]?.locale)) as string | null) : null;
  return resolveLocale({ user, cookie: jar.get(LOCALE_COOKIE)?.value, acceptLanguage: h.get("accept-language") });
}

/** `const t = await getT();` then `t("Sign in")`. */
export async function getT(): Promise<Translate> {
  return translator(await getLocale());
}
