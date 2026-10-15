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
  return (pools().app ??= new pg.Pool({ connectionString: need("DATABASE_URL"), max: 10 }));
}

/** Admin pool: schema owner. Only migrations and tenant provisioning use it. */
export function adminPool(): pg.Pool {
  return (pools().admin ??= new pg.Pool({ connectionString: need("DATABASE_ADMIN_URL"), max: 3 }));
}

export async function closePools(): Promise<void> {
  const p = pools();
  await Promise.all([p.app?.end(), p.admin?.end()]);
  holder.__melooPools = {};
}
