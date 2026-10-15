import type pg from "pg";
import { adminPool, appPool, type Tx } from "./pool";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function run<T>(pool: pg.Pool, setup: ((c: Tx) => Promise<void>) | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (setup) await setup(client);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Run `fn` in one transaction as the app role with the tenant bound.
 * Row-level security reads `app.tenant_id`, so every query inside sees only this tenant.
 */
export function withTenant<T>(tenantId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!UUID.test(tenantId)) throw new Error("withTenant: invalid tenant id");
  return run(appPool(), (c) => c.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]).then(() => {}), fn);
}

/** Admin transaction (schema owner). Not for request handling. */
export function withAdmin<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return run(adminPool(), null, fn);
}
