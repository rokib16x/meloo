import type { Tx } from "@/platform/db/pool";
import { defineModule } from "@/platform/modules/define";

async function seedDefaults(tx: Tx, tenantId: string): Promise<void> {
  for (const [name, count, unit] of [["Monthly", 1, "month"], ["Quarterly", 3, "month"], ["Yearly", 1, "year"]] as const) {
    await tx.query("INSERT INTO sub_plan (tenant_id, name, interval_count, interval_unit) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [tenantId, name, count, unit]);
  }
  for (const name of ["Too expensive", "Missing features", "Switched to a competitor", "No longer needed", "Unhappy with service", "Other"]) {
    await tx.query("INSERT INTO sub_close_reason (tenant_id, name) VALUES ($1,$2) ON CONFLICT DO NOTHING", [tenantId, name]);
  }
}

export default defineModule({
  name: "subscriptions",
  version: "0.2.0",
  label: "Subscriptions",
  category: "Sales",
  application: true,
  depends: ["billing"],
  entities: { "subscriptions.subscription": { table: "sub_subscription", shared: true }, "subscriptions.plan": { table: "sub_plan", shared: true }, "subscriptions.close_reason": { table: "sub_close_reason", shared: true } },
  ownedTables: ["sub_close_reason", "sub_invoice", "sub_line", "sub_subscription", "sub_plan"],
  groups: [
    { key: "subscriptions.reader", label: "Subscriptions: Read only", implies: ["billing.reader"], scopable: true },
    { key: "subscriptions.user", label: "Subscriptions: Salesperson (add and change)", implies: ["subscriptions.reader", "contacts.user"] },
    { key: "subscriptions.manager", label: "Subscriptions: Manager (plans, delete, bill now)", implies: ["subscriptions.user", "billing.user"] },
  ],
  acl: [
    { group: "subscriptions.reader", entity: "subscriptions.subscription", read: true },
    { group: "subscriptions.reader", entity: "subscriptions.plan", read: true },
    { group: "subscriptions.reader", entity: "subscriptions.close_reason", read: true },
    { group: "subscriptions.manager", entity: "subscriptions.close_reason", read: true, write: true, create: true, delete: true },
    { group: "subscriptions.user", entity: "subscriptions.subscription", read: true, write: true, create: true },
    { group: "subscriptions.manager", entity: "subscriptions.subscription", read: true, write: true, create: true, delete: true, actions: ["bill", "export"] },
    { group: "subscriptions.manager", entity: "subscriptions.plan", read: true, write: true, create: true, delete: true },
  ],
  menus: [{ key: "subscriptions.root", label: "Subscriptions", route: "/subscriptions", groups: ["subscriptions.reader"], sequence: 32 }],
  roles: [
    { name: "Subscriptions Reader", groups: ["subscriptions.reader"] },
    { name: "Subscriptions Salesperson", groups: ["subscriptions.user"] },
    { name: "Subscriptions Manager", groups: ["subscriptions.manager"] },
  ],
  async install({ tx, tenantId }) {
    await seedDefaults(tx, tenantId);
  },
});
