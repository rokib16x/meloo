import { defineResource } from "@/platform/api/resource";
import { getRecord } from "@/platform/api/engine";
import { convertLead, createLead, deleteLead, deleteLostReason, deleteStage, deleteTag, deleteTeam, createTag, loseLead, restoreLead, saveLostReason, saveStage, saveTeam, updateLead, winLead, type LeadInput } from "./service";

export const leads = defineResource({
  name: "leads", singular: "lead", title: "Leads and opportunities", entity: "crm.lead", table: "crm_lead", label: "name",
  joins: "LEFT JOIN crm_stage s ON s.id = r.stage_id LEFT JOIN app_user u ON u.id = r.owner_id",
  fields: {
    number: { type: "text", readOnly: true },
    name: { type: "text", required: true },
    kind: { type: "enum", enum: ["lead", "opportunity"], readOnly: true, description: "A lead becomes an opportunity with the convert action" },
    state: { type: "enum", enum: ["open", "won", "lost"], readOnly: true },
    stageId: { type: "ref", column: "stage_id", ref: "crm-stages" },
    stageName: { type: "text", expr: "s.name" },
    contactId: { type: "ref", column: "contact_id", ref: "contacts" },
    contactName: { type: "text", column: "contact_name" },
    companyName: { type: "text", column: "company_name" },
    email: { type: "text" },
    phone: { type: "text" },
    expectedRevenue: { type: "money", column: "expected_revenue" },
    probability: { type: "decimal", description: "Percent, 0 to 100" },
    weightedRevenue: { type: "money", expr: "round(r.expected_revenue * r.probability / 100, 2)", description: "Expected revenue times probability" },
    priority: { type: "integer", description: "0 normal to 3 very high" },
    ownerId: { type: "ref", column: "owner_id" },
    ownerName: { type: "text", expr: "u.name" },
    teamId: { type: "ref", column: "team_id", ref: "sales-teams" },
    expectedClose: { type: "date", column: "expected_close" },
    lostReasonId: { type: "ref", column: "lost_reason_id", ref: "lost-reasons", readOnly: true },
    closedAt: { type: "datetime", column: "closed_at", readOnly: true },
    source: { type: "text" },
    notes: { type: "text" },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.name", "r.number", "r.contact_name", "r.company_name", "r.email"],
  defaultSort: "-createdAt",
  statusField: "state",
  versionField: "updated_at",
  events: ["created", "updated", "deleted", "converted", "won", "lost", "restored"],
  create: (ctx, body) => createLead(ctx, body as LeadInput),
  update: (ctx, id, body) => updateLead(ctx, id, body as Partial<LeadInput>),
  remove: (ctx, id) => deleteLead(ctx, id),
  actions: {
    convert: { description: "Qualify a lead into an opportunity", from: ["open"], input: { createContact: { type: "boolean" } }, run: (ctx, id, b) => convertLead(ctx, id, { createContact: b.createContact === true }) },
    win: { description: "Mark an opportunity as won", from: ["open"], run: (ctx, id) => winLead(ctx, id) },
    lose: { description: "Mark a deal as lost", from: ["open"], input: { reasonId: { type: "ref" } }, run: (ctx, id, b) => loseLead(ctx, id, typeof b.reasonId === "string" ? b.reasonId : undefined) },
    restore: { description: "Reopen a won or lost deal", from: ["won", "lost"], run: (ctx, id) => restoreLead(ctx, id) },
  },
});

export const crmStages = defineResource({
  name: "crm-stages", singular: "crm-stage", title: "Pipeline stages", entity: "crm.stage", table: "crm_stage", label: "name",
  fields: { name: { type: "text", required: true }, seq: { type: "integer", description: "Order, lowest first" }, probability: { type: "decimal" } },
  search: ["r.name"], defaultSort: "seq",
  create: async (ctx, b) => saveStage(ctx, b as { name: string }),
  update: async (ctx, id, b) => saveStage(ctx, { ...(b as { name: string }), id, name: String((b as { name?: string }).name ?? (await getRecord(ctx, crmStages, id)).name) }),
  remove: (ctx, id) => deleteStage(ctx, id),
});

export const lostReasons = defineResource({
  name: "lost-reasons", singular: "lost-reason", title: "Lost reasons", entity: "crm.lost_reason", table: "crm_lost_reason", label: "name",
  fields: { name: { type: "text", required: true }, isActive: { type: "boolean", column: "is_active" } },
  search: ["r.name"], defaultSort: "name",
  create: async (ctx, b) => saveLostReason(ctx, b as { name: string }),
  update: async (ctx, id, b) => saveLostReason(ctx, { ...(b as object), id, name: String((b as { name?: string }).name ?? (await getRecord(ctx, lostReasons, id)).name) }),
  remove: (ctx, id) => deleteLostReason(ctx, id),
});

export const crmTags = defineResource({
  name: "crm-tags", singular: "crm-tag", title: "Pipeline tags", entity: "crm.tag", table: "crm_tag", label: "name",
  fields: { name: { type: "text", required: true } },
  search: ["r.name"], defaultSort: "name",
  create: async (ctx, b) => createTag(ctx, String((b as { name?: string }).name ?? "")),
  remove: (ctx, id) => deleteTag(ctx, id),
});

export const salesTeams = defineResource({
  name: "sales-teams", singular: "sales-team", title: "Sales teams", entity: "crm.team", table: "crm_team", label: "name",
  fields: { name: { type: "text", required: true }, leaderId: { type: "ref", column: "leader_id" }, isActive: { type: "boolean", column: "is_active" } },
  search: ["r.name"], defaultSort: "name", activeField: "is_active",
  create: async (ctx, b) => saveTeam(ctx, b as { name: string }),
  update: async (ctx, id, b) => saveTeam(ctx, { ...(b as object), id, name: String((b as { name?: string }).name ?? (await getRecord(ctx, salesTeams, id)).name) }),
  remove: (ctx, id) => deleteTeam(ctx, id),
});
