import { createHash, randomBytes } from "node:crypto";
import { appPool, type Tx } from "../db/pool";
import { withTenant } from "../db/tx";
import { checkPasswordPolicy, hashPassword, verifyPassword } from "./password";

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
  const problem = checkPasswordPolicy(password);
  if (problem) throw new Error(problem);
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
  return withTenant(user.tenantId, async (tx) => {
    const r = await tx.query("SELECT password_hash FROM app_user WHERE id = $1 FOR UPDATE", [user.userId]);
    if (!(await verifyPassword(current, r.rows[0]?.password_hash ?? null))) return "wrong_password";
    await setPasswordTx(tx, user.tenantId, user.userId, next, false);
    return "ok";
  });
}

/**
 * Check credentials and open a session. Every failure looks the same to the caller (null):
 * unknown company, unknown user, wrong password, inactive user and locked account are not distinguishable.
 */
export async function login(slug: string, email: string, password: string): Promise<Login | null> {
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
    const secret = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await tx.query("INSERT INTO session (tenant_id, user_id, token_hash, expires_at) VALUES ($1,$2,$3,$4)", [tenantId, u.id, sha256(secret), expiresAt]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'login.ok','user',$3)", [tenantId, u.id, u.id]);
    return { token: `${tenantId}.${secret}`, expiresAt, user: { tenantId, userId: u.id as string, name: u.name, email: u.email, mustChangePassword: u.must_change_password } };
  });
}

/** Look up the session behind a cookie value. The tenant id in the cookie is only a hint; row-level security does the checking. */
export async function resolveSession(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const [tenantId, secret] = token.split(".");
  if (!tenantId || !secret || !UUID.test(tenantId)) return null;
  return withTenant(tenantId, async (tx) => {
    const r = await tx.query(
      `SELECT u.id, u.name, u.email, u.must_change_password FROM session s JOIN app_user u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now() AND u.is_active`,
      [sha256(secret)],
    );
    const u = r.rows[0];
    return u ? { tenantId, userId: u.id as string, name: u.name as string, email: u.email as string, mustChangePassword: u.must_change_password as boolean } : null;
  });
}

export async function logout(token: string | undefined): Promise<void> {
  if (!token) return;
  const [tenantId, secret] = token.split(".");
  if (!tenantId || !secret || !UUID.test(tenantId)) return;
  await withTenant(tenantId, (tx) => tx.query("DELETE FROM session WHERE token_hash = $1", [sha256(secret)]));
}
