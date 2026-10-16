import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { withTenant } from "../db/tx";
import { UserError } from "../errors";
import { assertGroup, type Ctx } from "../security/authorize";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADMIN = "base.security_admin";
/** How long an access token lives. An integration asks for a new one when it runs out. */
export const ACCESS_TOKEN_SECONDS = 3600;

export interface ClientRow { id: string; name: string; scope: "read" | "write"; areas: string[]; user_name: string; created_at: string; last_used_at: string | null; revoked_at: string | null }

/** Register an integration that acts as the person making it. The secret is shown once and only its hash is kept. */
export async function createApiClient(actor: Ctx, name: string, scope: "read" | "write" = "read", areas: string[] = []): Promise<{ clientId: string; clientSecret: string }> {
  const label = name.trim();
  if (!label) throw new UserError("Give the integration a name.");
  const picked = [...new Set(areas.map((a) => a.trim().toLowerCase()).filter(Boolean))];
  if (picked.some((a) => !/^[a-z][a-z0-9_]*$/.test(a))) throw new UserError("Unknown area.");
  return withTenant(actor.tenantId, async (tx) => {
    await assertGroup(tx, actor.userId, ADMIN);
    const secret = randomBytes(32).toString("base64url");
    const r = await tx.query("INSERT INTO api_client (tenant_id, user_id, name, secret_hash, scope, areas) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [actor.tenantId, actor.userId, label.slice(0, 80), sha256(secret), scope === "write" ? "write" : "read", picked]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'api_client.create','api_client',$3,$4)", [actor.tenantId, actor.userId, r.rows[0].id, JSON.stringify({ name: label })]);
    return { clientId: `${actor.tenantId}.${r.rows[0].id}`, clientSecret: secret };
  });
}

export async function listApiClients(actor: Ctx): Promise<ClientRow[]> {
  return withTenant(actor.tenantId, async (tx) => {
    await assertGroup(tx, actor.userId, ADMIN);
    return (await tx.query("SELECT c.id, c.name, c.scope, c.areas, u.name AS user_name, c.created_at::text, c.last_used_at::text, c.revoked_at::text FROM api_client c JOIN app_user u ON u.id = c.user_id ORDER BY c.created_at DESC")).rows;
  });
}

/** Revoking a client also ends the access tokens it already handed out. */
export async function revokeApiClient(actor: Ctx, id: string): Promise<void> {
  await withTenant(actor.tenantId, async (tx) => {
    await assertGroup(tx, actor.userId, ADMIN);
    await tx.query("UPDATE api_client SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL", [id]);
    await tx.query("UPDATE api_token SET revoked_at = now() WHERE client_id = $1 AND revoked_at IS NULL", [id]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'api_client.revoke','api_client',$3)", [actor.tenantId, actor.userId, id]);
  });
}

export type TokenResult =
  | { ok: true; access_token: string; token_type: "Bearer"; expires_in: number; scope: string }
  | { ok: false; error: "invalid_client" | "invalid_scope" };

/**
 * The client-credentials grant. Returns a bearer token that works on /api/v1 like any other, for an hour.
 * A client may ask for less access than it has (`scope=read`), never more. Wrong id or secret, a revoked client and a deactivated owner all look the same.
 */
export async function exchangeClientCredentials(clientId: string, clientSecret: string, requestedScope?: string): Promise<TokenResult> {
  const [tenantId, id] = clientId.split(".");
  if (!tenantId || !id || !UUID.test(tenantId) || !UUID.test(id)) return { ok: false, error: "invalid_client" };
  return withTenant(tenantId, async (tx) => {
    const r = await tx.query(
      `SELECT c.secret_hash, c.scope, c.areas, c.user_id FROM api_client c JOIN app_user u ON u.id = c.user_id WHERE c.id = $1 AND c.revoked_at IS NULL AND u.is_active`,
      [id],
    );
    const c = r.rows[0];
    const given = Buffer.from(sha256(clientSecret));
    const real = Buffer.from((c?.secret_hash as string | undefined) ?? sha256("no such client"));
    if (!c || given.length !== real.length || !timingSafeEqual(given, real)) return { ok: false as const, error: "invalid_client" as const };
    let scope: "read" | "write" = c.scope;
    const want = (requestedScope ?? "").trim();
    if (want) {
      if (want !== "read" && want !== "write") return { ok: false as const, error: "invalid_scope" as const };
      if (want === "write" && c.scope === "read") return { ok: false as const, error: "invalid_scope" as const };
      scope = want;
    }
    const secret = randomBytes(32).toString("base64url");
    await tx.query(
      "INSERT INTO api_token (tenant_id, user_id, name, token_hash, scope, areas, expires_at, client_id) VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(secs => $7), $8)",
      [tenantId, c.user_id, "oauth", sha256(secret), scope, c.areas, ACCESS_TOKEN_SECONDS, id],
    );
    await tx.query("UPDATE api_client SET last_used_at = now() WHERE id = $1", [id]);
    return { ok: true as const, access_token: `mlo_${tenantId}.${secret}`, token_type: "Bearer" as const, expires_in: ACCESS_TOKEN_SECONDS, scope };
  });
}
