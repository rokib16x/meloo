import type { Catalogue } from "./modules/catalogue";
import { installModules } from "./modules/installer";
import { withAdmin, withTenant } from "./db/tx";

/** Create a tenant (a customer) and install the protected core modules for it. */
export async function provisionTenant(cat: Catalogue, input: { name: string; slug: string }): Promise<string> {
  const id = await withAdmin(async (tx) => {
    const r = await tx.query("INSERT INTO tenant (name, slug) VALUES ($1,$2) RETURNING id", [input.name, input.slug]);
    // Every company starts with one root outlet: the company itself (headquarters).
    await tx.query("INSERT INTO outlet (tenant_id, parent_id, kind, name) VALUES ($1, NULL, 'company', $2)", [r.rows[0].id, input.name]);
    return r.rows[0].id as string;
  });
  await installModules(id, cat, cat.order.filter((n) => cat.get(n)!.protected));
  return id;
}

export async function findTenantId(slug: string): Promise<string | null> {
  return withAdmin(async (tx) => {
    const r = await tx.query("SELECT id FROM tenant WHERE slug = $1", [slug]);
    return (r.rows[0]?.id as string | undefined) ?? null;
  });
}

export async function findTenantSlug(tenantId: string): Promise<string | null> {
  return withAdmin(async (tx) => ((await tx.query("SELECT slug FROM tenant WHERE id = $1", [tenantId])).rows[0]?.slug as string | undefined) ?? null);
}

export async function createUser(tenantId: string, input: { email: string; name: string }): Promise<string> {
  return withTenant(tenantId, async (tx) => {
    const r = await tx.query("INSERT INTO app_user (tenant_id, email, name) VALUES ($1,$2,$3) RETURNING id", [tenantId, input.email.trim().toLowerCase(), input.name]);
    return r.rows[0].id as string;
  });
}

/** Give a user a role, company-wide (outlet/region scopes are enforced from Phase 1). */
export async function assignRole(tenantId: string, userId: string, roleName: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const role = await tx.query("SELECT id FROM role WHERE name = $1", [roleName]);
    if (!role.rowCount) throw new Error(`Unknown role "${roleName}"`);
    await tx.query("INSERT INTO user_role (tenant_id, user_id, role_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [tenantId, userId, role.rows[0].id]);
  });
}
