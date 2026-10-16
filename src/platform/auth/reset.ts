import { createHash, randomBytes } from "node:crypto";
import { appPool, type Tx } from "../db/pool";
import { withTenant } from "../db/tx";
import { queueMail } from "../mail/outbox";
import { renderMail } from "../mail/templates";
import { checkPasswordPolicy, PasswordPolicyError } from "./password";
import { setPasswordTx } from "./session";

export const RESET_TTL_MS = 60 * 60 * 1000;
export const INVITE_TTL_MS = 3 * 24 * 60 * 60 * 1000;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The base address reset links point at. Taken from configuration, never from the request, so a forged Host header can't redirect a link. */
export function appBaseUrl(): string {
  const url = process.env.MELOO_BASE_URL ?? (process.env.NODE_ENV === "production" ? "" : "http://localhost:3001");
  if (!url) throw new Error("Set MELOO_BASE_URL (for example https://erp.example.com) so password reset links point at your site.");
  return url.replace(/\/+$/, "");
}

/**
 * Start a reset for the account behind a company name and email. The caller always shows the same answer, whether or not the
 * account exists. If it does, a one-hour link is queued by email; older unused links stop working.
 */
export async function requestPasswordReset(slug: string, email: string): Promise<void> {
  // Resolve the link address first: a misconfigured server then fails the same way for every request, not only for real accounts.
  const base = appBaseUrl();
  const t = await appPool().query("SELECT tenant_id_by_slug($1) AS id", [slug.trim().toLowerCase()]);
  const tenantId = t.rows[0]?.id as string | null;
  if (!tenantId) return;
  await withTenant(tenantId, async (tx) => {
    const u = (await tx.query("SELECT id, name, email FROM app_user WHERE email = $1 AND is_active", [email.trim().toLowerCase()])).rows[0];
    if (!u) return;
    await tx.query("UPDATE password_reset SET used_at = now() WHERE user_id = $1 AND used_at IS NULL", [u.id]);
    const secret = randomBytes(32).toString("base64url");
    await tx.query("INSERT INTO password_reset (tenant_id, user_id, token_hash, expires_at) VALUES ($1,$2,$3,$4)", [tenantId, u.id, sha256(secret), new Date(Date.now() + RESET_TTL_MS)]);
    const link = `${base}/login/reset?token=${tenantId}.${secret}`;
    await queueMail(tx, tenantId, { to: u.email, ...(await renderMail(tx, "password_reset", { name: u.name, link })) });
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'password.reset_requested','user',$3)", [tenantId, u.id, u.id]);
  });
}

/** Create a one-time password link for a person and return the address. Older unused links stop working. */
export async function issueLinkTx(tx: Tx, tenantId: string, userId: string, ttlMs: number): Promise<string> {
  await tx.query("UPDATE password_reset SET used_at = now() WHERE user_id = $1 AND used_at IS NULL", [userId]);
  const secret = randomBytes(32).toString("base64url");
  await tx.query("INSERT INTO password_reset (tenant_id, user_id, token_hash, expires_at) VALUES ($1,$2,$3,$4)", [tenantId, userId, sha256(secret), new Date(Date.now() + ttlMs)]);
  return `${appBaseUrl()}/login/reset?token=${tenantId}.${secret}`;
}

async function findToken(tx: Parameters<Parameters<typeof withTenant>[1]>[0], secret: string) {
  return (await tx.query("SELECT id, user_id FROM password_reset WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() FOR UPDATE", [sha256(secret)])).rows[0] as { id: string; user_id: string } | undefined;
}

const split = (token: string): [string, string] | null => {
  const [tenantId, secret] = token.split(".");
  return tenantId && secret && UUID.test(tenantId) ? [tenantId, secret] : null;
};

/** Is this link still good? (Shown before asking for the new password.) */
export async function resetLinkValid(token: string): Promise<boolean> {
  const p = split(token);
  if (!p) return false;
  return withTenant(p[0], async (tx) => !!(await findToken(tx, p[1])));
}

/** Use a reset link to set a new password. The link works once; every session of the account ends; lockout clears. */
export async function completePasswordReset(token: string, newPassword: string): Promise<"ok" | "invalid" | string> {
  const p = split(token);
  if (!p) return "invalid";
  const problem = checkPasswordPolicy(newPassword);
  if (problem) return problem;
  try {
    return await withTenant(p[0], async (tx) => {
      const row = await findToken(tx, p[1]);
      if (!row) return "invalid";
      await tx.query("UPDATE password_reset SET used_at = now() WHERE id = $1", [row.id]);
      await setPasswordTx(tx, p[0], row.user_id, newPassword, false);
      await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'password.reset_done','user',$3)", [p[0], row.user_id, row.user_id]);
      return "ok";
    });
  } catch (e) {
    // The link is not used up: the person can try again with a stronger password.
    if (e instanceof PasswordPolicyError) return e.message;
    throw e;
  }
}
