import { defineModule } from "@/platform/modules/define";

/** Shop floor basics beyond the product card: carton and pack barcodes, price lists with quantity breaks, wholesale and loyalty prices. */
export default defineModule({
  name: "retail",
  version: "0.4.0",
  label: "Retail",
  category: "Sales",
  application: true,
  depends: ["catalog", "contacts"],
  entities: {
    "retail.barcode": { table: "retail_barcode", shared: true },
    "retail.pricelist": { table: "retail_price_list", shared: true },
    "retail.promo": { table: "retail_promo", shared: true },
    "retail.loyalty": { table: "retail_loyalty_entry", shared: true },
    "retail.giftcard": { table: "retail_gift_card", shared: true },
  },
  ownedTables: ["retail_coupon_use", "retail_customer_list", "retail_price", "retail_price_list", "retail_barcode", "retail_promo", "retail_loyalty_setting", "retail_loyalty_entry", "retail_gift_entry", "retail_gift_card"],
  // Points are a ledger: once there are entries, uninstalling is refused.
  appendOnlyTables: ["retail_loyalty_entry", "retail_gift_entry"],
  groups: [
    { key: "retail.reader", label: "Retail: Read only", implies: ["catalog.user", "contacts.reader", "base.user"] },
    { key: "retail.manager", label: "Retail: Manager (barcodes, price lists)", implies: ["retail.reader"] },
  ],
  acl: [
    { group: "retail.reader", entity: "retail.barcode", read: true },
    { group: "retail.reader", entity: "retail.pricelist", read: true },
    { group: "retail.reader", entity: "retail.promo", read: true },
    { group: "retail.reader", entity: "retail.loyalty", read: true },
    { group: "retail.reader", entity: "retail.giftcard", read: true },
    { group: "retail.manager", entity: "retail.giftcard", read: true, write: true, create: true },
    { group: "retail.manager", entity: "retail.promo", read: true, write: true, create: true, delete: true },
    { group: "retail.manager", entity: "retail.loyalty", read: true, write: true, create: true },
    { group: "retail.manager", entity: "retail.barcode", read: true, write: true, create: true, delete: true },
    { group: "retail.manager", entity: "retail.pricelist", read: true, write: true, create: true, delete: true },
  ],
  menus: [{ key: "retail.root", label: "Retail", route: "/retail", groups: ["retail.reader"], sequence: 45 }],
  roles: [
    { name: "Retail Reader", groups: ["retail.reader"] },
    { name: "Retail Manager", groups: ["retail.manager"] },
  ],
});
