import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "mail_gateway",
  version: "0.1.0",
  label: "Inbound mail",
  category: "Platform",
  application: true,
  depends: ["base"],
  entities: { "mail_gateway.alias": { table: "mail_alias", shared: true }, "mail_gateway.inbound": { table: "mail_inbound", shared: true } },
  ownedTables: ["mail_inbound", "mail_alias"],
  groups: [{ key: "mail_gateway.manager", label: "Inbound mail: Manager (set up addresses, see what arrived)", implies: ["base.user"] }],
  acl: [
    { group: "mail_gateway.manager", entity: "mail_gateway.alias", read: true, write: true, create: true, delete: true },
    { group: "mail_gateway.manager", entity: "mail_gateway.inbound", read: true },
  ],
  menus: [{ key: "mail_gateway.root", label: "Inbound mail", route: "/mail", groups: ["mail_gateway.manager"], sequence: 90 }],
  roles: [{ name: "Inbound Mail Manager", groups: ["mail_gateway.manager"] }],
});
