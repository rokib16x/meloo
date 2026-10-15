import { defineModule } from "@/platform/modules/define";

const STARTER_UNITS: { category: string; units: { name: string; ratio: string; base?: boolean }[] }[] = [
  { category: "Weight", units: [{ name: "kg", ratio: "1", base: true }, { name: "g", ratio: "0.001" }, { name: "tonne", ratio: "1000" }] },
  { category: "Volume", units: [{ name: "L", ratio: "1", base: true }, { name: "mL", ratio: "0.001" }] },
  { category: "Unit", units: [{ name: "pcs", ratio: "1", base: true }, { name: "dozen", ratio: "12" }, { name: "pair", ratio: "2" }] },
];

export default defineModule({
  name: "catalog",
  version: "0.3.0",
  label: "Products",
  category: "Sales",
  application: true,
  depends: ["base"],
  entities: {
    // Products, categories and units are shared by every outlet, so a viewer may be scoped to one outlet and still read them.
    "catalog.product": { table: "product", shared: true },
    "catalog.category": { table: "product_category", shared: true },
    "catalog.uom": { table: "uom", shared: true },
    "catalog.template": { table: "product_template", shared: true },
  },
  // Children first: products reference units and categories.
  ownedTables: ["product", "product_template", "product_category", "uom", "uom_category"],
  groups: [
    { key: "catalog.user", label: "Products: Viewer", implies: ["base.user"], scopable: true },
    { key: "catalog.manager", label: "Products: Manager (add and edit)", implies: ["catalog.user"] },
  ],
  acl: [
    { group: "catalog.user", entity: "catalog.product", read: true },
    { group: "catalog.user", entity: "catalog.category", read: true },
    { group: "catalog.user", entity: "catalog.uom", read: true },
    { group: "catalog.user", entity: "catalog.template", read: true },
    { group: "catalog.manager", entity: "catalog.template", read: true, write: true, create: true, delete: true },
    { group: "catalog.manager", entity: "catalog.product", read: true, write: true, create: true, delete: true },
    { group: "catalog.manager", entity: "catalog.category", read: true, write: true, create: true, delete: true },
    { group: "catalog.manager", entity: "catalog.uom", read: true, write: true, create: true },
  ],
  menus: [{ key: "catalog.root", label: "Products", route: "/catalog/products", groups: ["catalog.user"], sequence: 35 }],
  roles: [
    { name: "Products Viewer", groups: ["catalog.user"] },
    { name: "Products Manager", groups: ["catalog.manager"] },
  ],
  /** Every company starts with the common units so products can be created right away. */
  async install({ tx, tenantId }) {
    for (const c of STARTER_UNITS) {
      const cat = await tx.query("INSERT INTO uom_category (tenant_id, name) VALUES ($1,$2) RETURNING id", [tenantId, c.category]);
      for (const u of c.units) {
        await tx.query("INSERT INTO uom (tenant_id, category_id, name, ratio, is_base) VALUES ($1,$2,$3,$4,$5)", [
          tenantId,
          cat.rows[0].id,
          u.name,
          u.ratio,
          !!u.base,
        ]);
      }
    }
  },
});
