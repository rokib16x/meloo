import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "calendar",
  version: "0.1.0",
  label: "Calendar",
  category: "Productivity",
  application: true,
  entities: { "calendar.event": { table: "cal_event", shared: true } },
  ownedTables: ["cal_attendee", "cal_event"],
  groups: [
    { key: "calendar.user", label: "Calendar: Member (see shared events, make and invite to meetings)" },
    { key: "calendar.manager", label: "Calendar: Manager (see and change every meeting)", implies: ["calendar.user"] },
  ],
  acl: [
    { group: "calendar.user", entity: "calendar.event", read: true, write: true, create: true, delete: true },
    { group: "calendar.manager", entity: "calendar.event", read: true, write: true, create: true, delete: true },
  ],
  rules: [
    { name: "Everyone sees shared meetings", entity: "calendar.event", group: "calendar.user", predicate: { all: [{ field: "visibility", op: "eq", value: "everyone" }] }, appliesTo: ["read"] },
    // Group rules are OR-ed: a member changes only the meetings they organise, and always sees them.
    { name: "Organisers see and change their meetings", entity: "calendar.event", group: "calendar.user", predicate: { all: [{ field: "organizer_id", op: "eq", value: "$user.id" }] } },
    { name: "Managers see every meeting", entity: "calendar.event", group: "calendar.manager", predicate: { all: [] } },
  ],
  menus: [{ key: "calendar.root", label: "Calendar", route: "/calendar", groups: ["calendar.user"], sequence: 20 }],
  roles: [
    { name: "Calendar Member", groups: ["calendar.user"] },
    { name: "Calendar Manager", groups: ["calendar.manager"] },
  ],
});
