import pg from "pg";

export type Tx = pg.PoolClient;

// Dates are calendar days with no time zone: keep them as "YYYY-MM-DD" strings instead of local-midnight Date objects.
pg.types.setTypeParser(1082, (v) => v);

type Pools = { app?: pg.Pool; admin?: pg.Pool };
const holder = globalThis as unknown as { __melooPools?: Pools };
const pools = (): Pools => (holder.__melooPools ??= {});

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set (see .env.example)`);
  return v;
}

/** Runtime pool: non-superuser role, row-level security applies. */
export function appPool(): pg.Pool {
  return (pools().app ??= watch(new pg.Pool({ connectionString: need("DATABASE_URL"), max: 10 })));
}

/** Admin pool: schema owner. Only migrations and tenant provisioning use it. */
export function adminPool(): pg.Pool {
  return (pools().admin ??= watch(new pg.Pool({ connectionString: need("DATABASE_ADMIN_URL"), max: 3 })));
}

/**
 * An idle connection that the server drops (a database restart, a failover) emits an "error" event. With no listener Node treats
 * that as an uncaught exception, which would kill a worker process. The pool discards the broken connection and opens a new one on
 * the next request, so all that is needed here is to say so.
 */
function watch(pool: pg.Pool): pg.Pool {
  pool.on("error", (err) => console.error("Database connection dropped (the pool will reconnect):", err.message));
  return pool;
}

export async function closePools(): Promise<void> {
  const p = pools();
  await Promise.all([p.app?.end(), p.admin?.end()]);
  holder.__melooPools = {};
}
