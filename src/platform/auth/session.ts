import { createHash, randomBytes } from "node:crypto";
import { appPool, type Tx } from "../db/pool";
import { withTenant } from "../db/tx";
import { checkPasswordPolicy, hashPassword, PasswordPolicyError, verifyPassword } from "./password";
import { loadPolicyTx } from "./policy";
import { sign, unsign } from "./secrets";
import { hasTwoFactorTx, verifySecondFactorTx } from "./twofactor";
import { rateKey, rateLimit } from "../security/ratelimit";

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;

export interface SessionUser {
  tenantId: string;
  userId: string;
  name: string;
  email: string;
  /** Set when an admin created the account or reset the password; the user must choose a new one. */
  mustChangePassword: boolean;
}
export interface Login {
  token: string;
  expiresAt: Date;
  user: SessionUser;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Set a user's password inside an existing transaction (also ends all their sessions). */
export async function setPasswordTx(tx: Tx, tenantId: string, userId: string, password: string, mustChange = false): Promise<void> {
  const problem = checkPasswordPolicy(password, await loadPolicyTx(tx));
  if (problem) throw new PasswordPolicyError(problem);
  const hash = await hashPassword(password);
  {
    const r = await tx.query(
      "UPDATE app_user SET password_hash = $2, failed_logins = 0, locked_until = NULL, must_change_password = $3 WHERE id = $1",
      [userId, hash, mustChange],
    );
    if (r.rowCount !== 1) throw new Error("Unknown user");
    await tx.query("DELETE FROM session WHERE user_id = $1", [userId]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'user.password_set','user',$3)", [tenantId, userId, userId]);
  }
}

/** Set or change a user's password (also ends their other sessions). */
export async function setPassword(tenantId: string, userId: string, password: string, mustChange = false): Promise<void> {
  await withTenant(tenantId, (tx) => setPasswordTx(tx, tenantId, userId, password, mustChange));
}

/** The signed-in user changes their own password. Ends every session, so they sign in again. */
export async function changeOwnPassword(user: SessionUser, current: string, next: string): Promise<"ok" | "wrong_password" | string> {
  const problem = checkPasswordPolicy(next);
  if (problem) return problem;
  try {
    return await withTenant(user.tenantId, async (tx) => {
      const r = await tx.query("SELECT password_hash FROM app_user WHERE id = $1 FOR UPDATE", [user.userId]);
      if (!(await verifyPassword(current, r.rows[0]?.password_hash ?? null))) return "wrong_password";
      await setPasswordTx(tx, user.tenantId, user.userId, next, false);
      return "ok";
    });
  } catch (e) {
    if (e instanceof PasswordPolicyError) return e.message;
    throw e;
  }
}

/** Open a session for someone the sign-up flow has just created and verified (their email code stands in for the password check). */
export async function openSessionForNewUser(tenantId: string, userId: string): Promise<Login> {
  return withTenant(tenantId, async (tx) => {
    const u = (await tx.query("SELECT id, name, email, must_change_password FROM app_user WHERE id = $1", [userId])).rows[0];
    if (!u) throw new Error("Unknown user");
    return openSession(tx, tenantId, u);
  });
}

export type LoginResult = { kind: "session"; login: Login } | { kind: "second_factor"; challenge: string };
export const CHALLENGE_TTL_MS = 5 * 60 * 1000;

/** Open a session for a user (after the password, and the second factor when they have one). */
async function openSession(tx: Tx, tenantId: string, u: { id: string; name: string; email: string; must_change_password: boolean }): Promise<Login> {
  const secret = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await tx.query("INSERT INTO session (tenant_id, user_id, token_hash, expires_at) VALUES ($1,$2,$3,$4)", [tenantId, u.id, sha256(secret), expiresAt]);
  await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'login.ok','user',$3)", [tenantId, u.id, u.id]);
  return { token: `${tenantId}.${secret}`, expiresAt, user: { tenantId, userId: u.id, name: u.name, email: u.email, mustChangePassword: u.must_change_password } };
}

/** For callers that only handle password sign-in: people with two-factor can't get a session this way. */
export async function login(slug: string, email: string, password: string): Promise<Login | null> {
  const r = await beginLogin(slug, email, password);
  return r?.kind === "session" ? r.login : null;
}

/**
 * Check the password. A person without two-factor gets their session; a person with it gets a five-minute challenge to
 * answer with a code. Every failure looks the same to the caller (null): unknown company, unknown user, wrong password,
 * inactive user and locked account are not distinguishable.
 */
export async function beginLogin(slug: string, email: string, password: string): Promise<LoginResult | null> {
  const t = await appPool().query("SELECT tenant_id_by_slug($1) AS id", [slug.trim().toLowerCase()]);
  const tenantId = t.rows[0]?.id as string | null;
  if (!tenantId) {
    await verifyPassword(password, null);
    return null;
  }

  return withTenant(tenantId, async (tx) => {
    const found = await tx.query(
      "SELECT id, name, email, password_hash, is_active, failed_logins, locked_until, must_change_password FROM app_user WHERE email = $1 FOR UPDATE",
      [email.trim().toLowerCase()],
    );
    const u = found.rows[0];
    const locked = !!u?.locked_until && new Date(u.locked_until) > new Date();
    const ok = await verifyPassword(password, u?.is_active && !locked ? u.password_hash : null);

    if (!u) return null;
    if (!ok) {
      if (!locked) {
        const failed = u.failed_logins + 1;
        await tx.query("UPDATE app_user SET failed_logins = $2, locked_until = $3 WHERE id = $1", [
          u.id,
          failed,
          failed >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCKOUT_MS) : null,
        ]);
        await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'login.failed','user',$3,$4)", [
          tenantId,
          u.id,
          u.id,
          JSON.stringify({ failed }),
        ]);
      }
      return null;
    }

    await tx.query("UPDATE app_user SET failed_logins = 0, locked_until = NULL WHERE id = $1", [u.id]);
    if (await hasTwoFactorTx(tx, u.id)) return { kind: "second_factor" as const, challenge: sign(`${tenantId}.${u.id}`, CHALLENGE_TTL_MS) };
    return { kind: "session" as const, login: await openSession(tx, tenantId, u) };
  });
}

/** Answer the challenge with a code from the app or a recovery code. Wrong guesses are limited per account. */
export async function completeSecondFactor(challenge: string, code: string): Promise<Login | null> {
  const payload = unsign(challenge);
  const [tenantId, userId] = payload?.split(".") ?? [];
  if (!tenantId || !userId || !UUID.test(tenantId) || !UUID.test(userId)) return null;
  const v = await rateLimit(rateKey("totp", userId), { limit: 6, windowSec: 10 * 60 });
  if (!v.ok) return null;
  return withTenant(tenantId, async (tx) => {
    const u = (await tx.query("SELECT id, name, email, must_change_password FROM app_user WHERE id = $1 AND is_active", [userId])).rows[0];
    if (!u || !(await verifySecondFactorTx(tx, userId, code))) {
      if (u) await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'login.2fa_failed','user',$3)", [tenantId, userId, userId]);
      return null;
    }
    return openSession(tx, tenantId, u);
  });
}

/** Look up the session behind a cookie value. The tenant id in the cookie is only a hint; row-level security does the checking. */
export async function resolveSession(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const [tenantId, secret] = token.split(".");
  if (!tenantId || !secret || !UUID.test(tenantId)) return null;
  return withTenant(tenantId, async (tx) => {
    const r = await tx.query(
      `SELECT u.id, u.name, u.email, u.must_change_password FROM session s JOIN app_user u ON u.id = s.user_id LEFT JOIN auth_policy p ON p.tenant_id = s.tenant_id
        WHERE s.token_hash = $1 AND s.expires_at > now() AND u.is_active AND (p.idle_minutes IS NULL OR s.last_seen_at > now() - make_interval(mins => p.idle_minutes))`,
      [sha256(secret)],
    );
    const u = r.rows[0];
    // Using the system keeps a session alive: note it, at most once a minute.
    if (u) await tx.query("UPDATE session SET last_seen_at = now() WHERE token_hash = $1 AND last_seen_at < now() - interval '1 minute'", [sha256(secret)]);
    return u ? { tenantId, userId: u.id as string, name: u.name as string, email: u.email as string, mustChangePassword: u.must_change_password as boolean } : null;
  });
}

export async function logout(token: string | undefined): Promise<void> {
  if (!token) return;
  const [tenantId, secret] = token.split(".");
  if (!tenantId || !secret || !UUID.test(tenantId)) return;
  await withTenant(tenantId, (tx) => tx.query("DELETE FROM session WHERE token_hash = $1", [sha256(secret)]));
}
