import { catalogue } from "../modules";
import { closePools } from "../src/platform/db/pool";
import { runMigrations } from "../src/platform/db/migrate";
import { withAdmin, withTenant } from "../src/platform/db/tx";
import { assignRole, createUser, provisionTenant } from "../src/platform/tenants";
import type { Ctx } from "../src/platform/security/authorize";

export { catalogue, closePools, withAdmin, withTenant };

export async function freshDb(): Promise<void> {
  await runMigrations(catalogue);
  await withAdmin((tx) => tx.query("TRUNCATE tenant CASCADE"));
}

let n = 0;
export async function newTenant(label = "t"): Promise<string> {
  return provisionTenant(catalogue, { name: label, slug: `${label}-${++n}-${Date.now() % 100000}` });
}

export async function newUser(tenantId: string, name: string, role?: string): Promise<Ctx> {
  const userId = await createUser(tenantId, { email: `${name}-${++n}@example.test`, name });
  if (role) await assignRole(tenantId, userId, role);
  return { tenantId, userId };
}

export async function addNote(ctx: Ctx, title: string): Promise<string> {
  return withTenant(ctx.tenantId, async (tx) => {
    const r = await tx.query("INSERT INTO note (tenant_id, owner_id, title) VALUES ($1,$2,$3) RETURNING id", [ctx.tenantId, ctx.userId, title]);
    return r.rows[0].id as string;
  });
}
