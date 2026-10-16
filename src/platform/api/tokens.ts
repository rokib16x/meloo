import { createHash, randomBytes } from "node:crypto";
import { withTenant } from "../db/tx";
import type { SessionUser } from "../auth/session";
import { assertGroup, type Ctx } from "../security/authorize";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADMIN = "base.security_admin";

export interface TokenRow { id: string; name: string; scope: "read" | "write"; areas: string[]; user_name: string; created_at: string; last_used_at: string | null; revoked_at: string | null }

/** Make a token for yourself. The full value is returned once and never stored; lose it and make a new one. */
export async function createApiToken(actor: Ctx, name: string, scope: "read" | "write" = "read", areas: string[] = []): Promise<string> {
  const label = name.trim();
  if (!label) throw new Error("Give the token a name.");
  return withTenant(actor.tenantId, async (tx) => {
    await assertGroup(tx, actor.userId, ADMIN);
    const secret = randomBytes(32).toString("base64url");
    const picked = [...new Set(areas.map((a) => a.trim().toLowerCase()).filter(Boolean))];
    if (picked.some((a) => !/^[a-z][a-z0-9_]*$/.test(a))) throw new Error("Unknown area.");
    await tx.query("INSERT INTO api_token (tenant_id, user_id, name, token_hash, scope, areas) VALUES ($1,$2,$3,$4,$5,$6)", [actor.tenantId, actor.userId, label.slice(0, 80), sha256(secret), scope === "write" ? "write" : "read", picked]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'api_token.create','api_token',$3,$4)", [actor.tenantId, actor.userId, String(actor.userId), JSON.stringify({ name: label })]);
    return `mlo_${actor.tenantId}.${secret}`;
  });
}

export async function listApiTokens(actor: Ctx): Promise<TokenRow[]> {
  return withTenant(actor.tenantId, async (tx) => {
    await assertGroup(tx, actor.userId, ADMIN);
    return (await tx.query("SELECT t.id, t.name, t.scope, t.areas, u.name AS user_name, t.created_at::text, t.last_used_at::text, t.revoked_at::text FROM api_token t JOIN app_user u ON u.id = t.user_id ORDER BY t.created_at DESC")).rows;
  });
}

export async function revokeApiToken(actor: Ctx, id: string): Promise<void> {
  await withTenant(actor.tenantId, async (tx) => {
    await assertGroup(tx, actor.userId, ADMIN);
    await tx.query("UPDATE api_token SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL", [id]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'api_token.revoke','api_token',$3)", [actor.tenantId, actor.userId, id]);
  });
}

/** The person behind a bearer token, or null. A deactivated person's tokens stop working at once. */
export async function resolveApiToken(header: string | null): Promise<(SessionUser & { scope: "read" | "write"; areas: string[] }) | null> {
  const m = /^Bearer\s+mlo_([^.\s]+)\.(\S+)$/i.exec(header ?? "");
  if (!m || !UUID.test(m[1]!)) return null;
  const tenantId = m[1]!;
  return withTenant(tenantId, async (tx) => {
    const r = await tx.query(
      `UPDATE api_token t SET last_used_at = now() FROM app_user u
        WHERE t.token_hash = $1 AND t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at > now()) AND u.id = t.user_id AND u.is_active
        RETURNING u.id, u.name, u.email, t.scope, t.areas`,
      [sha256(m[2]!)],
    );
    const u = r.rows[0];
    return u ? { tenantId, userId: u.id as string, name: u.name as string, email: u.email as string, mustChangePassword: false, scope: u.scope as "read" | "write", areas: (u.areas as string[]) ?? [] } : null;
  });
}
