import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "quality",
  version: "0.2.0",
  label: "Quality",
  category: "Operations",
  application: true,
  depends: ["catalog"],
  entities: { "quality.point": { table: "q_point", shared: true }, "quality.check": { table: "q_check", shared: true }, "quality.alert": { table: "q_alert", shared: true } },
  ownedTables: ["q_alert", "q_check", "q_point"],
  groups: [
    { key: "quality.reader", label: "Quality: Read only", implies: ["catalog.user"] },
    { key: "quality.user", label: "Quality: Inspector (do checks)", implies: ["quality.reader"] },
    { key: "quality.manager", label: "Quality: Manager (what to check, accept failed goods)", implies: ["quality.user"] },
  ],
  acl: [
    { group: "quality.reader", entity: "quality.point", read: true },
    { group: "quality.reader", entity: "quality.check", read: true },
    { group: "quality.reader", entity: "quality.alert", read: true },
    { group: "quality.user", entity: "quality.alert", read: true, write: true, create: true },
    { group: "quality.manager", entity: "quality.alert", read: true, write: true, create: true, delete: true },
    { group: "quality.user", entity: "quality.check", read: true, write: true },
    { group: "quality.manager", entity: "quality.check", read: true, write: true, actions: ["accept"] },
    { group: "quality.manager", entity: "quality.point", read: true, write: true, create: true, delete: true },
  ],
  menus: [{ key: "quality.root", label: "Quality", route: "/quality", groups: ["quality.reader"], sequence: 42 }],
  roles: [
    { name: "Quality Reader", groups: ["quality.reader"] },
    { name: "Quality Inspector", groups: ["quality.user"] },
    { name: "Quality Manager", groups: ["quality.manager"] },
  ],
});
