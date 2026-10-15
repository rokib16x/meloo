import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { adminPool } from "./pool";
import type { Catalogue } from "../modules/catalogue";

const LOCK_KEY = 727001;

/**
 * Apply every module's SQL migrations in dependency order. The schema is shared by all tenants,
 * so this runs once per deployment, not once per install. Applied files are checksummed:
 * editing a migration that already ran is an error.
 */
export async function runMigrations(cat: Catalogue, modulesDir = join(process.cwd(), "modules")): Promise<string[]> {
  const client = await adminPool().connect();
  const applied: string[] = [];
  try {
    await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
    await client.query(`CREATE TABLE IF NOT EXISTS platform_migration (
      module text NOT NULL, name text NOT NULL, checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (module, name))`);

    for (const module of cat.order) {
      const dir = join(modulesDir, module, "migrations");
      const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith(".sql")).sort();
      for (const file of files) {
        const sql = await readFile(join(dir, file), "utf8");
        const checksum = createHash("sha256").update(sql).digest("hex");
        const prev = await client.query("SELECT checksum FROM platform_migration WHERE module=$1 AND name=$2", [module, file]);
        if (prev.rowCount) {
          if (prev.rows[0].checksum !== checksum) throw new Error(`Migration ${module}/${file} was edited after it was applied`);
          continue;
        }
        try {
          await client.query("BEGIN");
          await client.query(sql);
          await client.query("INSERT INTO platform_migration (module, name, checksum) VALUES ($1,$2,$3)", [module, file, checksum]);
          await client.query("COMMIT");
        } catch (err) {
          await client.query("ROLLBACK").catch(() => {});
          throw new Error(`Migration ${module}/${file} failed: ${(err as Error).message}`);
        }
        applied.push(`${module}/${file}`);
      }
    }
    return applied;
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => {});
    client.release();
  }
}
