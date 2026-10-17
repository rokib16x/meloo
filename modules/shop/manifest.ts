import type { Tx } from "@/platform/db/pool";
import { defineModule } from "@/platform/modules/define";

async function seedDefaults(tx: Tx, tenantId: string): Promise<void> {
  await tx.query("INSERT INTO shop_setting (tenant_id) VALUES ($1) ON CONFLICT DO NOTHING", [tenantId]);
}

export default defineModule({
  name: "shop",
  version: "0.1.0",
  label: "Online shop",
  category: "Sales",
  application: true,
  depends: ["website", "sales", "contacts"],
  entities: { "shop.setting": { table: "shop_setting", shared: true }, "shop.product": { table: "shop_product", shared: true }, "shop.order": { table: "shop_order", shared: true } },
  ownedTables: ["shop_order", "shop_product", "shop_setting"],
  groups: [
    // Web orders are made as the seller, who needs to confirm sales orders and add customers: this group carries those rights.
    { key: "shop.manager", label: "Online shop: Manager (what is for sale, rules, web orders)", implies: ["sales.manager", "contacts.user", "website.editor"] },
  ],
  acl: [
    { group: "shop.manager", entity: "shop.setting", read: true, write: true, create: true },
    { group: "shop.manager", entity: "shop.product", read: true, write: true, create: true, delete: true },
    { group: "shop.manager", entity: "shop.order", read: true },
  ],
  menus: [{ key: "shop.root", label: "Online shop", route: "/shop", groups: ["shop.manager"], sequence: 51 }],
  roles: [{ name: "Shop Manager", groups: ["shop.manager"] }],
  async install({ tx, tenantId }) {
    await seedDefaults(tx, tenantId);
  },
});
