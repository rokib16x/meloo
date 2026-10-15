import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "fleet",
  version: "0.1.0",
  label: "Fleet and trips",
  category: "Operations",
  application: true,
  depends: ["accounting", "billing", "contacts"],
  entities: {
    "fleet.vehicle": { table: "vehicle", outletColumn: "outlet_id" },
    "fleet.trip": { table: "trip", outletColumn: "outlet_id" },
    "fleet.advance": { table: "crew_advance", outletColumn: "outlet_id" },
  },
  ownedTables: ["trip_cost", "trip_crew", "trip", "vehicle"],
  appendOnlyTables: ["crew_advance"],
  groups: [
    { key: "fleet.reader", label: "Fleet: Read only", implies: ["accounting.reader", "contacts.reader"], scopable: true },
    { key: "fleet.user", label: "Fleet: Dispatcher (plan trips, record costs and crew)", implies: ["fleet.reader"], scopable: true },
    { key: "fleet.manager", label: "Fleet: Manager (vans, complete trips, pay crew)", implies: ["fleet.user", "billing.user"], scopable: true },
  ],
  acl: [
    { group: "fleet.reader", entity: "fleet.vehicle", read: true },
    { group: "fleet.reader", entity: "fleet.trip", read: true },
    { group: "fleet.reader", entity: "fleet.advance", read: true },
    { group: "fleet.user", entity: "fleet.trip", read: true, write: true, create: true, delete: true },
    // complete = finish a trip and book its costs, crew pay and the client's invoice; pay_crew = pay crew and give advances.
    { group: "fleet.manager", entity: "fleet.vehicle", read: true, write: true, create: true },
    { group: "fleet.manager", entity: "fleet.trip", read: true, write: true, create: true, delete: true, actions: ["complete"] },
    { group: "fleet.manager", entity: "fleet.advance", read: true, create: true, actions: ["pay_crew"] },
  ],
  menus: [{ key: "fleet.root", label: "Fleet", route: "/fleet", groups: ["fleet.reader"], sequence: 43 }],
  roles: [
    { name: "Fleet Reader", groups: ["fleet.reader"] },
    { name: "Dispatcher", groups: ["fleet.user"] },
    { name: "Fleet Manager", groups: ["fleet.manager"] },
  ],
});
