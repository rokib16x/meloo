import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "appointments",
  version: "0.4.0",
  label: "Appointments",
  category: "Services",
  application: true,
  depends: ["calendar"],
  entities: { "appointments.type": { table: "appt_type", shared: true }, "appointments.booking": { table: "appt_booking", shared: true } },
  ownedTables: ["appt_booking", "appt_link", "appt_slot", "appt_type_resource", "appt_resource", "appt_closing", "appt_google", "appt_hours", "appt_question", "appt_type", "appt_type_staff"],
  groups: [
    { key: "appointments.user", label: "Appointments: Member (see kinds and bookings)", implies: ["calendar.user"] },
    { key: "appointments.manager", label: "Appointments: Manager (set up kinds, hours and staff, cancel bookings)", implies: ["appointments.user"] },
  ],
  acl: [
    { group: "appointments.user", entity: "appointments.type", read: true },
    { group: "appointments.user", entity: "appointments.booking", read: true },
    { group: "appointments.manager", entity: "appointments.type", read: true, write: true, create: true, delete: true },
    { group: "appointments.manager", entity: "appointments.booking", read: true, write: true, create: true },
  ],
  menus: [{ key: "appointments.root", label: "Appointments", route: "/appointments", groups: ["appointments.user"], sequence: 25 }],
  roles: [
    { name: "Appointments Member", groups: ["appointments.user"] },
    { name: "Appointments Manager", groups: ["appointments.manager"] },
  ],
});
