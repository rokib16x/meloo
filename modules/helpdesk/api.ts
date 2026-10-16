import { defineResource } from "@/platform/api/resource";
import { getRecord } from "@/platform/api/engine";
import { assignTicket, closeTicket, createTicket, deleteSla, deleteStage, deleteTeam, deleteTicket, moveTicket, reopenTicket, respondToTicket, saveSla, saveStage, saveTeam, updateTicket, type TicketInput } from "./service";

export const tickets = defineResource({
  name: "tickets", singular: "ticket", title: "Helpdesk tickets", entity: "helpdesk.ticket", table: "helpdesk_ticket", label: "subject",
  joins: "JOIN helpdesk_team tm ON tm.id = r.team_id JOIN helpdesk_stage s ON s.id = r.stage_id LEFT JOIN party p ON p.id = r.customer_id",
  fields: {
    number: { type: "text", readOnly: true },
    subject: { type: "text", required: true },
    description: { type: "text" },
    teamId: { type: "ref", column: "team_id", ref: "helpdesk-teams" },
    teamName: { type: "text", expr: "tm.name" },
    stageId: { type: "ref", column: "stage_id", ref: "ticket-stages", readOnly: true },
    stageName: { type: "text", expr: "s.name" },
    priority: { type: "integer", description: "0 normal to 3 urgent" },
    customerId: { type: "ref", column: "customer_id", ref: "contacts" },
    customerName: { type: "text", expr: "COALESCE(p.name, r.customer_email)" },
    customerEmail: { type: "text", column: "customer_email" },
    assigneeId: { type: "ref", column: "assignee_id" },
    channel: { type: "enum", enum: ["manual", "email", "portal", "phone"] },
    firstResponseAt: { type: "datetime", column: "first_response_at", readOnly: true },
    firstResponseDue: { type: "datetime", column: "first_response_due", readOnly: true },
    resolutionDue: { type: "datetime", column: "resolution_due", readOnly: true },
    closedAt: { type: "datetime", column: "closed_at", readOnly: true },
    isClosed: { type: "boolean", expr: "(r.closed_at IS NOT NULL)" },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.subject", "r.number", "p.name", "r.customer_email"], defaultSort: "-createdAt", versionField: "updated_at",
  events: ["created", "updated", "answered", "closed", "reopened", "deleted"],
  create: (ctx, b) => createTicket(ctx, b as TicketInput),
  update: (ctx, id, b) => updateTicket(ctx, id, b as Partial<TicketInput>),
  remove: (ctx, id) => deleteTicket(ctx, id),
  actions: {
    respond: { description: "Answer the customer (starts and stops the first-answer clock)", input: { body: { type: "text", required: true } }, run: (ctx, id, b) => respondToTicket(ctx, id, String(b.body ?? "")) },
    assign: { description: "Give the ticket to someone, or to nobody", input: { userId: { type: "ref" } }, run: (ctx, id, b) => assignTicket(ctx, id, typeof b.userId === "string" && b.userId ? b.userId : null) },
    move: { description: "Move to another stage", input: { stageId: { type: "ref", required: true } }, run: (ctx, id, b) => moveTicket(ctx, id, String(b.stageId ?? "")) },
    close: { description: "Close the ticket as solved", run: (ctx, id) => closeTicket(ctx, id) },
    reopen: { description: "Reopen a closed ticket", run: (ctx, id) => reopenTicket(ctx, id) },
  },
});

export const helpdeskTeams = defineResource({
  name: "helpdesk-teams", singular: "helpdesk-team", title: "Helpdesk teams", entity: "helpdesk.team", table: "helpdesk_team", label: "name",
  fields: { name: { type: "text", required: true }, assignment: { type: "enum", enum: ["manual", "balanced"] }, isActive: { type: "boolean", column: "is_active" } },
  search: ["r.name"], defaultSort: "name", activeField: "is_active",
  create: (ctx, b) => saveTeam(ctx, b as { name: string }),
  update: async (ctx, id, b) => saveTeam(ctx, { ...(b as object), id, name: String((b as { name?: string }).name ?? (await getRecord(ctx, helpdeskTeams, id)).name) }),
  remove: (ctx, id) => deleteTeam(ctx, id),
});

export const ticketStages = defineResource({
  name: "ticket-stages", singular: "ticket-stage", title: "Ticket stages", entity: "helpdesk.stage", table: "helpdesk_stage", label: "name",
  fields: { name: { type: "text", required: true }, seq: { type: "integer" }, isClosing: { type: "boolean", column: "is_closing" } },
  search: ["r.name"], defaultSort: "seq",
  create: (ctx, b) => saveStage(ctx, b as { name: string }),
  update: async (ctx, id, b) => saveStage(ctx, { ...(b as object), id, name: String((b as { name?: string }).name ?? (await getRecord(ctx, ticketStages, id)).name) }),
  remove: (ctx, id) => deleteStage(ctx, id),
});

export const slaPolicies = defineResource({
  name: "sla-policies", singular: "sla-policy", title: "Service levels", entity: "helpdesk.sla", table: "helpdesk_sla", label: "name",
  fields: {
    name: { type: "text", required: true }, teamId: { type: "ref", column: "team_id", ref: "helpdesk-teams" }, minPriority: { type: "integer", column: "min_priority" },
    kind: { type: "enum", enum: ["first_response", "resolution"], required: true }, targetHours: { type: "decimal", column: "target_hours", required: true }, isActive: { type: "boolean", column: "is_active" },
  },
  search: ["r.name"], defaultSort: "name", activeField: "is_active",
  create: (ctx, b) => saveSla(ctx, b as Parameters<typeof saveSla>[1]),
  remove: (ctx, id) => deleteSla(ctx, id),
});
