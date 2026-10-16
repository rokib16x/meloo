import { defineResource } from "@/platform/api/resource";
import { createEvent, deleteEvent, updateEvent, type EventInput } from "./service";

export const calendarEvents = defineResource({
  name: "calendar-events", singular: "calendar-event", title: "Meetings", entity: "calendar.event", table: "cal_event", label: "title",
  joins: "JOIN app_user o ON o.id = r.organizer_id",
  fields: {
    title: { type: "text", required: true },
    startsAt: { type: "datetime", column: "starts_at", required: true },
    endsAt: { type: "datetime", column: "ends_at", required: true },
    allDay: { type: "boolean", column: "all_day" },
    location: { type: "text" },
    description: { type: "text" },
    organizerId: { type: "ref", column: "organizer_id", readOnly: true },
    organizerName: { type: "text", expr: "o.name" },
    visibility: { type: "enum", enum: ["everyone", "private"] },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.title", "r.location"], defaultSort: "startsAt", versionField: "updated_at",
  events: ["created", "updated", "deleted"],
  create: (ctx, b) => createEvent(ctx, b as unknown as EventInput),
  update: (ctx, id, b) => updateEvent(ctx, id, b as Partial<EventInput>),
  remove: (ctx, id) => deleteEvent(ctx, id),
});
