import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "contacts",
  version: "0.1.0",
  label: "Contacts",
  category: "Sales",
  application: true,
  depends: ["base"],
  entities: { "contacts.party": { table: "party" } },
  ownedTables: ["party"],
  groups: [
    { key: "contacts.user", label: "Contacts: Staff (add and edit)", implies: ["base.user"] },
    { key: "contacts.manager", label: "Contacts: Manager (also delete)", implies: ["contacts.user"] },
    { key: "contacts.reader", label: "Contacts: Read only", implies: ["base.user"] },
  ],
  acl: [
    { group: "contacts.reader", entity: "contacts.party", read: true },
    { group: "contacts.user", entity: "contacts.party", read: true, write: true, create: true },
    { group: "contacts.manager", entity: "contacts.party", read: true, write: true, create: true, delete: true, actions: ["export"] },
  ],
  menus: [{ key: "contacts.root", label: "Contacts", route: "/contacts", groups: ["contacts.reader", "contacts.user"], sequence: 30 }],
  roles: [
    { name: "Contacts Reader", groups: ["contacts.reader"] },
    { name: "Contacts Staff", groups: ["contacts.user"] },
    { name: "Contacts Manager", groups: ["contacts.manager"] },
  ],
});
