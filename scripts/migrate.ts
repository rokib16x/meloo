import { catalogue } from "../modules";
import { closePools } from "../src/platform/db/pool";
import { runMigrations } from "../src/platform/db/migrate";

try {
  const applied = await runMigrations(catalogue);
  console.log(applied.length ? `Applied:\n  ${applied.join("\n  ")}` : "Database is up to date.");
} finally {
  await closePools();
}
