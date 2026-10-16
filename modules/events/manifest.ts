import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "events",
  version: "0.1.0",
  label: "Events",
  category: "Marketing",
  application: true,
  entities: { "events.event": { table: "ev_event", shared: true } },
  ownedTables: ["ev_registration", "ev_event"],
  groups: [
    { key: "events.user", label: "Events: Organiser (make events, see and check in the people who registered)" },
    { key: "events.manager", label: "Events: Manager (delete events)", implies: ["events.user"] },
  ],
  acl: [
    { group: "events.user", entity: "events.event", read: true, write: true, create: true },
    { group: "events.manager", entity: "events.event", read: true, write: true, create: true, delete: true },
  ],
  menus: [{ key: "events.root", label: "Events", route: "/events", groups: ["events.user"], sequence: 53 }],
  roles: [
    { name: "Events Organiser", groups: ["events.user"] },
    { name: "Events Manager", groups: ["events.manager"] },
  ],
});
