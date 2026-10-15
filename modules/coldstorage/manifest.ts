import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "coldstorage",
  version: "0.1.0",
  label: "Cold storage rental",
  category: "Operations",
  application: true,
  depends: ["billing", "inventory", "accounting"],
  entities: {
    "coldstorage.room": { table: "storage_room", outletColumn: "outlet_id" },
    "coldstorage.contract": { table: "storage_contract", outletColumn: "outlet_id" },
    "coldstorage.charge": { table: "storage_charge", outletColumn: "outlet_id" },
  },
  ownedTables: ["storage_snapshot", "storage_charge", "storage_contract", "storage_room"],
  appendOnlyTables: ["storage_invoice_run"],
  groups: [
    { key: "coldstorage.reader", label: "Cold storage: Read only", implies: ["billing.reader", "inventory.reader"], scopable: true },
    { key: "coldstorage.user", label: "Cold storage: Operator (rooms, extra charges)", implies: ["coldstorage.reader"], scopable: true },
    { key: "coldstorage.manager", label: "Cold storage: Manager (contracts, monthly billing)", implies: ["coldstorage.user", "billing.user"], scopable: true },
  ],
  acl: [
    { group: "coldstorage.reader", entity: "coldstorage.room", read: true },
    { group: "coldstorage.reader", entity: "coldstorage.contract", read: true },
    { group: "coldstorage.reader", entity: "coldstorage.charge", read: true },
    { group: "coldstorage.user", entity: "coldstorage.room", read: true, write: true, create: true },
    { group: "coldstorage.user", entity: "coldstorage.charge", read: true, write: true, create: true, delete: true },
    // bill = create the monthly invoice for a contract; rates and terms are agreed per client, so managers own contracts.
    { group: "coldstorage.manager", entity: "coldstorage.contract", read: true, write: true, create: true, actions: ["bill"] },
  ],
  menus: [{ key: "coldstorage.root", label: "Cold storage", route: "/coldstorage", groups: ["coldstorage.reader"], sequence: 42 }],
  roles: [
    { name: "Cold Storage Reader", groups: ["coldstorage.reader"] },
    { name: "Cold Storage Operator", groups: ["coldstorage.user"] },
    { name: "Cold Storage Manager", groups: ["coldstorage.manager"] },
  ],
});
