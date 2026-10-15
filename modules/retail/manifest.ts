import { defineModule } from "@/platform/modules/define";

/** Shop floor basics beyond the product card: carton and pack barcodes, price lists with quantity breaks, wholesale and loyalty prices. */
export default defineModule({
  name: "retail",
  version: "0.1.0",
  label: "Retail",
  category: "Sales",
  application: true,
  depends: ["catalog", "contacts"],
  entities: {
    "retail.barcode": { table: "retail_barcode", shared: true },
    "retail.pricelist": { table: "retail_price_list", shared: true },
  },
  ownedTables: ["retail_customer_list", "retail_price", "retail_price_list", "retail_barcode"],
  groups: [
    { key: "retail.reader", label: "Retail: Read only", implies: ["catalog.user", "contacts.reader", "base.user"] },
    { key: "retail.manager", label: "Retail: Manager (barcodes, price lists)", implies: ["retail.reader"] },
  ],
  acl: [
    { group: "retail.reader", entity: "retail.barcode", read: true },
    { group: "retail.reader", entity: "retail.pricelist", read: true },
    { group: "retail.manager", entity: "retail.barcode", read: true, write: true, create: true, delete: true },
    { group: "retail.manager", entity: "retail.pricelist", read: true, write: true, create: true, delete: true },
  ],
  menus: [{ key: "retail.root", label: "Retail", route: "/retail", groups: ["retail.reader"], sequence: 45 }],
  roles: [
    { name: "Retail Reader", groups: ["retail.reader"] },
    { name: "Retail Manager", groups: ["retail.manager"] },
  ],
});
