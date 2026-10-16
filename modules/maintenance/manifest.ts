import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "maintenance",
  version: "0.1.0",
  label: "Maintenance",
  category: "Operations",
  application: true,
  entities: { "maintenance.equipment": { table: "mt_equipment", shared: true }, "maintenance.request": { table: "mt_request", shared: true } },
  ownedTables: ["mt_request", "mt_plan", "mt_equipment"],
  groups: [
    { key: "maintenance.reader", label: "Maintenance: Read only" },
    { key: "maintenance.user", label: "Maintenance: Technician (raise and work requests)", implies: ["maintenance.reader"] },
    { key: "maintenance.manager", label: "Maintenance: Manager (equipment, preventive plans, delete)", implies: ["maintenance.user"] },
  ],
  acl: [
    { group: "maintenance.reader", entity: "maintenance.equipment", read: true },
    { group: "maintenance.reader", entity: "maintenance.request", read: true },
    { group: "maintenance.user", entity: "maintenance.request", read: true, write: true, create: true },
    { group: "maintenance.manager", entity: "maintenance.equipment", read: true, write: true, create: true, delete: true },
    { group: "maintenance.manager", entity: "maintenance.request", read: true, write: true, create: true, delete: true, actions: ["export"] },
  ],
  menus: [{ key: "maintenance.root", label: "Maintenance", route: "/maintenance", groups: ["maintenance.reader"], sequence: 44 }],
  roles: [
    { name: "Maintenance Reader", groups: ["maintenance.reader"] },
    { name: "Maintenance Technician", groups: ["maintenance.user"] },
    { name: "Maintenance Manager", groups: ["maintenance.manager"] },
  ],
});
