import { cookies } from "next/headers";
import { redirect } from "next/navigation";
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
  return s;
}

export async function userHasGroup(s: SessionUser, groupKey: string): Promise<boolean> {
  return withTenant(s.tenantId, (tx) => hasGroup(tx, s.userId, groupKey));
}
