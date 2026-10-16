import pg from "pg";

/** Tests empty the tenant table, so they run in their own database and never touch the demo company. */
export default async function setup(): Promise<void> {
  const swap = (url: string) => url.replace(/\/[^/?]+(\?|$)/, "/meloo_test$1");
  const admin = process.env.DATABASE_ADMIN_URL;
  if (!admin) return;
  const c = new pg.Client({ connectionString: admin });
  await c.connect();
  try {
    const have = await c.query("SELECT 1 FROM pg_database WHERE datname = 'meloo_test'");
    if (have.rowCount === 0) await c.query("CREATE DATABASE meloo_test");
  } finally {
    await c.end();
  }
  // Default privileges belong to a database, so the app role needs them set up again in the test one.
  const t = new pg.Client({ connectionString: swap(admin) });
  await t.connect();
  try {
    await t.query(`GRANT CONNECT ON DATABASE meloo_test TO meloo_app; GRANT USAGE ON SCHEMA public TO meloo_app;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO meloo_app;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO meloo_app;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO meloo_app;`);
  } finally {
    await t.end();
  }
  process.env.DATABASE_ADMIN_URL = swap(admin);
  if (process.env.DATABASE_URL) process.env.DATABASE_URL = swap(process.env.DATABASE_URL);
}
