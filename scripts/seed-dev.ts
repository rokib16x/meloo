// Local development data only. Creates a demo company with sample users so you can sign in.
// Refuses to run in production. The password below is a throwaway dev value, not a secret.
import { catalogue } from "../modules";
import { closePools } from "../src/platform/db/pool";
import { withAdmin } from "../src/platform/db/tx";
import { setPassword } from "../src/platform/auth/session";
import { installModules } from "../src/platform/modules/installer";
import { assignRole, createUser, findTenantId, provisionTenant } from "../src/platform/tenants";

const DEV_PASSWORD = "meloo-dev-password";
const SLUG = "demo";

const USERS = [
  { email: "owner@demo.test", name: "Olive Owner", role: "Owner" },
  { email: "manager@demo.test", name: "Carol Manager", role: "Notes Manager" },
  { email: "member@demo.test", name: "Alice Member", role: "Notes Member" },
  { email: "nobody@demo.test", name: "Erin Newcomer", role: null },
];

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("seed-dev must not run in production");
  let tenantId = await findTenantId(SLUG);
  if (tenantId) await withAdmin((tx) => tx.query("DELETE FROM tenant WHERE id = $1", [tenantId]));
  tenantId = await provisionTenant(catalogue, { name: "Demo Co", slug: SLUG });
  await installModules(tenantId, catalogue, ["notes"]);

  for (const u of USERS) {
    const id = await createUser(tenantId, { email: u.email, name: u.name });
    await setPassword(tenantId, id, DEV_PASSWORD);
    if (u.role) await assignRole(tenantId, id, u.role);
  }
  console.log(`Demo company "${SLUG}" ready. Sign in as ${USERS.map((u) => u.email).join(", ")}.`);
  console.log("Password for all of them: see DEV_PASSWORD in scripts/seed-dev.ts");
}

try {
  await main();
} finally {
  await closePools();
}
