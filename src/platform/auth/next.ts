import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { withTenant } from "../db/tx";
import { hasGroup } from "../security/authorize";
import { resolveSession, type SessionUser } from "./session";

export const SESSION_COOKIE = "meloo_session";

// Secure cookies are the default in production; set MELOO_COOKIE_SECURE=false only for plain-http local testing.
const secure = () => (process.env.MELOO_COOKIE_SECURE ?? String(process.env.NODE_ENV === "production")) !== "false";

export async function setSessionCookie(token: string, expires: Date): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: secure(), path: "/", expires });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function currentSession(): Promise<SessionUser | null> {
  return resolveSession((await cookies()).get(SESSION_COOKIE)?.value);
}

export async function sessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

export async function requireSession(): Promise<SessionUser> {
  const s = await currentSession();
  if (!s) redirect("/login");
  if (s.mustChangePassword) redirect("/account/password");
  return s;
}

/** For pages that only people with a permission may see. Others get the same "not found" as a missing page. */
export async function requireGroup(groupKey: string): Promise<SessionUser> {
  const s = await requireSession();
  if (!(await userHasGroup(s, groupKey))) notFound();
  return s;
}

export async function userHasGroup(s: SessionUser, groupKey: string): Promise<boolean> {
  return withTenant(s.tenantId, (tx) => hasGroup(tx, s.userId, groupKey));
}

export async function requireAnyGroup(groupKeys: string[]): Promise<SessionUser> {
  const s = await requireSession();
  for (const k of groupKeys) if (await userHasGroup(s, k)) return s;
  notFound();
}
