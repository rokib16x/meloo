import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "payments_online",
  version: "0.1.0",
  label: "Online payments",
  category: "Finance",
  depends: ["billing"],
  entities: {
    "payments_online.provider": { table: "pay_provider", shared: true },
    "payments_online.transaction": { table: "pay_transaction", shared: true },
  },
  ownedTables: ["pay_transaction", "pay_link", "pay_provider"],
  groups: [
    { key: "payments_online.manager", label: "Online payments: Manager (set up payment services, see attempts)", implies: ["billing.user"] },
  ],
  acl: [
    { group: "payments_online.manager", entity: "payments_online.provider", read: true, write: true, create: true, delete: true },
    { group: "payments_online.manager", entity: "payments_online.transaction", read: true },
    // Anyone who writes invoices can make a payment link and see how it went.
    { group: "billing.user", entity: "payments_online.transaction", read: true },
  ],
  roles: [{ name: "Online Payments Manager", groups: ["payments_online.manager"] }],
});
