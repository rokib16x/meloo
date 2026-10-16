import { defineResource } from "@/platform/api/resource";
import { getRecord } from "@/platform/api/engine";
import { createApplicant, createOpening, deleteApplicant, deleteOpening, deleteStage, hireApplicant, moveApplicant, refuseApplicant, reopenApplicant, saveStage, setOpeningState, updateApplicant, updateOpening, type ApplicantInput, type OpeningInput } from "./service";

export const openings = defineResource({
  name: "openings", singular: "opening", title: "Job openings", entity: "recruitment.opening", table: "rec_opening", label: "name",
  joins: "LEFT JOIN hr_job j ON j.id = r.job_id LEFT JOIN hr_department d ON d.id = r.department_id",
  fields: {
    name: { type: "text", required: true },
    jobId: { type: "ref", column: "job_id", ref: "jobs" }, jobName: { type: "text", expr: "j.name" },
    departmentId: { type: "ref", column: "department_id", ref: "departments" }, departmentName: { type: "text", expr: "d.name" },
    recruiterId: { type: "ref", column: "recruiter_id" },
    positions: { type: "integer" },
    description: { type: "text" },
    state: { type: "enum", enum: ["open", "closed"], readOnly: true },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.name"], defaultSort: "name", statusField: "state", versionField: "updated_at",
  events: ["created", "updated", "closed", "reopened", "deleted"],
  create: (ctx, b) => createOpening(ctx, b as OpeningInput),
  update: (ctx, id, b) => updateOpening(ctx, id, b as Partial<OpeningInput>),
  remove: (ctx, id) => deleteOpening(ctx, id),
  actions: {
    close: { description: "Stop taking applicants", from: ["open"], run: (ctx, id) => setOpeningState(ctx, id, "closed") },
    reopen: { description: "Take applicants again", from: ["closed"], run: (ctx, id) => setOpeningState(ctx, id, "open") },
  },
});

export const applicants = defineResource({
  name: "applicants", singular: "applicant", title: "Applicants", entity: "recruitment.applicant", table: "rec_applicant", label: "name",
  joins: "JOIN rec_opening o ON o.id = r.opening_id JOIN rec_stage s ON s.id = r.stage_id",
  fields: {
    number: { type: "text", readOnly: true },
    openingId: { type: "ref", column: "opening_id", ref: "openings", required: true }, openingName: { type: "text", expr: "o.name" },
    stageId: { type: "ref", column: "stage_id", ref: "applicant-stages", readOnly: true }, stageName: { type: "text", expr: "s.name" },
    name: { type: "text", required: true },
    email: { type: "text" }, phone: { type: "text" }, source: { type: "text" },
    priority: { type: "integer", description: "0 normal to 3 excellent" },
    expectedSalary: { type: "money", column: "expected_salary" },
    notes: { type: "text" },
    state: { type: "enum", enum: ["active", "hired", "refused"], readOnly: true },
    refuseReason: { type: "text", column: "refuse_reason", readOnly: true },
    employeeId: { type: "ref", column: "employee_id", ref: "employees", readOnly: true },
    appliedOn: { type: "date", column: "applied_on", readOnly: true },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.name", "r.number", "r.email", "o.name"], defaultSort: "-createdAt", statusField: "state", versionField: "updated_at",
  events: ["created", "updated", "moved", "refused", "hired", "deleted"],
  create: (ctx, b) => createApplicant(ctx, b as ApplicantInput),
  update: (ctx, id, b) => updateApplicant(ctx, id, b as Partial<ApplicantInput>),
  remove: (ctx, id) => deleteApplicant(ctx, id),
  actions: {
    move: { description: "Move to another stage", from: ["active"], input: { stageId: { type: "ref", required: true } }, run: (ctx, id, b) => moveApplicant(ctx, id, String(b.stageId ?? "")) },
    refuse: { description: "Refuse, with a reason", from: ["active"], input: { reason: { type: "text", required: true } }, run: (ctx, id, b) => refuseApplicant(ctx, id, String(b.reason ?? "")) },
    reopen: { description: "Bring a refused applicant back", from: ["refused"], run: (ctx, id) => reopenApplicant(ctx, id) },
    hire: { description: "Hire: creates the employee record", from: ["active"], input: { hireDate: { type: "date" } }, run: async (ctx, id, b) => (await hireApplicant(ctx, id, { hireDate: typeof b.hireDate === "string" ? b.hireDate : undefined })).applicant },
  },
});

export const applicantStages = defineResource({
  name: "applicant-stages", singular: "applicant-stage", title: "Recruitment stages", entity: "recruitment.stage", table: "rec_stage", label: "name",
  fields: { name: { type: "text", required: true }, seq: { type: "integer" }, isHired: { type: "boolean", column: "is_hired" } },
  search: ["r.name"], defaultSort: "seq",
  create: (ctx, b) => saveStage(ctx, b as { name: string }),
  update: async (ctx, id, b) => saveStage(ctx, { ...(b as object), id, name: String((b as { name?: string }).name ?? (await getRecord(ctx, applicantStages, id)).name) }),
  remove: (ctx, id) => deleteStage(ctx, id),
});
