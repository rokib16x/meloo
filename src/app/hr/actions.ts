"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  addHoliday, cancelLeave, createAllocation, createEmployee, decideLeave, deleteAllocation, deleteDepartment, deleteEmployee, deleteHoliday, deleteJob, requestLeave, saveDepartment, saveJob,
  saveLeaveType, savePrivate, saveWorkLocation, deleteWorkLocation, employeeTypes, departureReasons, setEmployeeState, setWeekend, updateEmployee, type EmployeeInput,
  WEEK, saveMandatoryDay, deleteMandatoryDay, type LeaveApproval,
} from "@modules/hr/service";
import { deleteAccrualPlan, runAccrualsNow, saveAccrualPlan } from "@modules/hr/accrual";
import { addResumeLine, deleteSkill, removeResumeLine, saveSkill, setEmployeeSkill } from "@modules/hr/skills";
import { addAttendance, checkIn, checkOut, deleteAttendance, setWorkHours } from "@modules/hr/attendance";
import { deletePlan, deletePlanStep, launchPlan, savePlan, savePlanStep, type PlanKind, type Responsible } from "@modules/hr/plans";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";
import { runBulk } from "../ui/bulk";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

async function run(work: () => Promise<unknown>, ok: string, to?: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/hr", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

function employeeFields(f: FormData): EmployeeInput {
  return { name: str(f, "name"), userId: str(f, "userId"), jobId: str(f, "jobId"), departmentId: str(f, "departmentId"), managerId: str(f, "managerId"), workEmail: str(f, "workEmail"), workPhone: str(f, "workPhone"), workMobile: str(f, "workMobile"), timezone: f.has("timezone") ? str(f, "timezone") : undefined, hrResponsibleId: f.has("hrResponsibleId") ? str(f, "hrResponsibleId") : undefined, leaveApproverId: f.has("leaveApproverId") ? str(f, "leaveApproverId") : undefined, expenseApproverId: f.has("expenseApproverId") ? str(f, "expenseApproverId") : undefined, badgeId: f.has("badgeId") ? str(f, "badgeId") : undefined, workLocationId: f.has("workLocationId") ? str(f, "workLocationId") : undefined, typeId: f.has("typeId") ? str(f, "typeId") : undefined, jobTitle: str(f, "jobTitle"), tags: str(f, "tags").split(",").map((x) => x.trim()).filter(Boolean), photo: f.has("photo") ? str(f, "photo") : undefined, hireDate: str(f, "hireDate"), weekLocations: f.has("loc_mon") ? WEEK.map((d) => str(f, `loc_${d}`)) : undefined };
}

function privateFields(f: FormData) {
  return {
    birthday: str(f, "birthday"), privateEmail: str(f, "privateEmail"), privatePhone: str(f, "privatePhone"), address: str(f, "address"), nationalId: str(f, "nationalId"), bankAccount: str(f, "bankAccount"),
    emergencyName: str(f, "emergencyName"), emergencyPhone: str(f, "emergencyPhone"), notes: str(f, "notes"), legalName: str(f, "legalName"), placeOfBirth: str(f, "placeOfBirth"), gender: str(f, "gender"),
    nationality: str(f, "nationality"), maritalStatus: str(f, "maritalStatus"), children: str(f, "children"), certificateLevel: str(f, "certificateLevel"), fieldOfStudy: str(f, "fieldOfStudy"),
    passportNo: str(f, "passportNo"), visaNo: str(f, "visaNo"), workPermitNo: str(f, "workPermitNo"), homeWorkDistance: str(f, "homeWorkDistance"),
    passportExpiry: str(f, "passportExpiry"), visaExpiry: str(f, "visaExpiry"), workPermitExpiry: str(f, "workPermitExpiry"), countryOfBirth: str(f, "countryOfBirth"),
    spouseName: str(f, "spouseName"), spouseBirthday: str(f, "spouseBirthday"), disabled: f.get("disabled") === "on", birthdayPublic: f.get("birthdayPublic") === "on",
  };
}

export async function createEmployeeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  const r = await run(async () => { id = (await createEmployee(s, employeeFields(f))).id; }, "");
  if (r && !r.ok) return r;
  redirect(`/hr/employees/${id}`);
}
export async function saveEmployeeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  // One Save for the whole profile: the work details, and the personal ones when the form carries them (only the person and HR see that tab).
  return run(async () => {
    await updateEmployee(s, str(f, "id"), employeeFields(f));
    if (f.has("birthday")) await savePrivate(s, str(f, "id"), privateFields(f) as Parameters<typeof savePrivate>[2]);
  }, t("Saved."));
}
export async function savePrivateAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => savePrivate(s, str(f, "id"), { birthday: str(f, "birthday"), privateEmail: str(f, "privateEmail"), privatePhone: str(f, "privatePhone"), address: str(f, "address"), nationalId: str(f, "nationalId"), bankAccount: str(f, "bankAccount"), emergencyName: str(f, "emergencyName"), emergencyPhone: str(f, "emergencyPhone"), notes: str(f, "notes") }), t("Saved."));
}
export async function employeeStateAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setEmployeeState(s, str(f, "id"), str(f, "state") === "left" ? "left" : "active", str(f, "on") || undefined, { reasonId: str(f, "reasonId"), note: str(f, "note") }), t("Done."));
}
export async function deleteEmployeeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteEmployee(s, str(f, "id")), t("Deleted."), "/hr");
}

export async function requestLeaveAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => requestLeave(s, { employeeId: str(f, "employeeId"), typeId: str(f, "typeId"), dateFrom: str(f, "dateFrom"), dateTo: str(f, "dateTo") || undefined, halfDay: f.get("halfDay") === "on", halfDayPeriod: str(f, "halfDayPeriod") === "pm" ? "pm" : "am", reason: str(f, "reason") }), t("Request sent."));
}
export async function decideLeaveAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => decideLeave(s, str(f, "id"), str(f, "decision") === "approve" ? "approve" : "refuse", str(f, "note")), t("Decision saved."));
}
export async function cancelLeaveAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => cancelLeave(s, str(f, "id")), t("Cancelled."));
}
export async function createAllocationAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => createAllocation(s, { employeeId: str(f, "employeeId"), typeId: str(f, "typeId"), days: str(f, "days"), validFrom: str(f, "validFrom"), validTo: str(f, "validTo") || undefined, note: str(f, "note") }), t("Allocated."));
}
export async function deleteAllocationAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await deleteAllocation(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/hr", "layout");
}

export async function saveDepartmentAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveDepartment(s, { id: str(f, "id") || undefined, name: str(f, "name"), managerId: f.has("managerId") ? str(f, "managerId") : undefined, parentId: f.has("parentId") ? str(f, "parentId") : undefined, color: f.has("color") ? str(f, "color") : undefined }), t("Saved."));
}
export async function deleteDepartmentAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await deleteDepartment(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/hr", "layout");
}
export async function deleteDepartmentFormAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteDepartment(s, str(f, "id")), t("Deleted."), "/hr/departments");
}
export async function saveJobAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveJob(s, { id: str(f, "id") || undefined, name: str(f, "name"), departmentId: str(f, "departmentId") || null, description: str(f, "description") }), t("Saved."));
}
export async function deleteJobFormAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteJob(s, str(f, "id")), t("Deleted."));
}
export async function deleteJobAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await deleteJob(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/hr", "layout");
}
export async function saveLeaveTypeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveLeaveType(s, { id: str(f, "id") || undefined, name: str(f, "name"), paid: f.get("paid") === "on", needsAllocation: f.get("needsAllocation") === "on", isActive: str(f, "id") ? f.get("isActive") === "on" : undefined,
    approval: (["none", "manager", "hr", "both"].includes(str(f, "approval")) ? str(f, "approval") : "manager") as LeaveApproval, needsDocument: f.get("needsDocument") === "on",
    allowNegative: f.get("allowNegative") === "on", maxNegative: str(f, "maxNegative") || "0", countCalendarDays: f.get("countCalendarDays") === "on", color: Number(str(f, "color") || 0),
  }), t("Saved."));
}
export async function addHolidayAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => addHoliday(s, { day: str(f, "day"), name: str(f, "name") }), t("Holiday added."));
}
export async function deleteHolidayFormAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteHoliday(s, str(f, "id")), t("Deleted."));
}
export async function deleteHolidayAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await deleteHoliday(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/hr", "layout");
}
export async function weekendAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setWeekend(s, f.getAll("day").map((x) => Number(x))), t("Saved."));
}

// ---------------------------------------------------------------- attendance

export async function checkInAction(_p: Result, _f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => checkIn(s), t("Checked in."));
}
export async function checkOutAction(_p: Result, _f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => checkOut(s), t("Checked out."));
}
export async function addAttendanceAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => addAttendance(s, { employeeId: str(f, "employeeId"), checkIn: str(f, "checkIn") ? new Date(str(f, "checkIn")).toISOString() : "", checkOut: str(f, "checkOut") ? new Date(str(f, "checkOut")).toISOString() : null, note: str(f, "note") }), t("Saved."));
}
export async function deleteAttendanceAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteAttendance(s, str(f, "id")), t("Deleted."));
}
export async function setWorkHoursAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setWorkHours(s, Number(str(f, "hours"))), t("Saved."));
}

export async function saveAccrualPlanAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveAccrualPlan(s, { id: String(f.get("id") ?? "") || undefined, name: String(f.get("name") ?? ""), typeId: String(f.get("typeId") ?? ""), daysPerMonth: String(f.get("daysPerMonth") ?? ""), afterMonths: String(f.get("afterMonths") ?? "") || 0, startsOn: String(f.get("startsOn") ?? ""), ...(f.has("id") ? { isActive: f.get("isActive") === "on" } : {}) }), t("Saved."));
}
export async function deleteAccrualPlanAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteAccrualPlan(s, String(f.get("id") ?? "")), t("Deleted."));
}
export async function runAccrualsAction(_p: Result, _f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const n = await runAccrualsNow(s);
    revalidatePath("/hr", "layout");
    return { ok: true, message: t("Credited {n} times.", { n }) };
  } catch (e) {
    return failure(e);
  }
}

export async function saveSkillAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveSkill(s, { id: str(f, "id") || undefined, name: str(f, "name"), isActive: str(f, "id") ? f.get("isActive") === "on" : undefined }), t("Saved."));
}
export async function deleteSkillAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteSkill(s, str(f, "id")), t("Deleted."));
}
export async function setEmployeeSkillAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setEmployeeSkill(s, str(f, "employeeId"), str(f, "skillId"), Number(str(f, "level") || 0)), t("Saved."));
}
export async function removeSkillAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await setEmployeeSkill(s, str(f, "employeeId"), str(f, "skillId"), 0).catch(() => undefined);
  revalidatePath("/hr", "layout");
}
export async function addResumeLineAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => addResumeLine(s, str(f, "employeeId"), { kind: str(f, "kind") as "experience", title: str(f, "title"), organisation: str(f, "organisation"), dateFrom: str(f, "dateFrom"), dateTo: str(f, "dateTo"), description: str(f, "description") }), t("Saved."));
}
export async function removeResumeLineAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await removeResumeLine(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/hr", "layout");
}

// ---- Configuration lists
export async function saveWorkLocationAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveWorkLocation(s, { id: str(f, "id") || undefined, name: str(f, "name"), kind: str(f, "kind") || "office", address: str(f, "address") }), t("Saved."));
}
export async function deleteWorkLocationAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteWorkLocation(s, str(f, "id")), t("Deleted."));
}
export async function saveEmployeeTypeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => employeeTypes.save(s, { id: str(f, "id") || undefined, name: str(f, "name") }), t("Saved."));
}
export async function deleteEmployeeTypeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => employeeTypes.remove(s, str(f, "id")), t("Deleted."));
}
export async function saveDepartureReasonAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => departureReasons.save(s, { id: str(f, "id") || undefined, name: str(f, "name") }), t("Saved."));
}
export async function deleteDepartureReasonAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => departureReasons.remove(s, str(f, "id")), t("Deleted."));
}

// Onboarding and offboarding plans.
export async function savePlanAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => savePlan(s, { id: str(f, "id") || undefined, name: str(f, "name"), kind: (str(f, "kind") || "onboarding") as PlanKind, isActive: f.has("id") ? f.get("isActive") === "on" : true }), t("Saved."));
}
export async function deletePlanAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deletePlan(s, str(f, "id")), t("Deleted."));
}
export async function savePlanStepAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => savePlanStep(s, {
    id: str(f, "id") || undefined, planId: str(f, "planId"), summary: str(f, "summary"), kind: (str(f, "kind") || "todo") as "todo",
    responsible: (str(f, "responsible") || "launcher") as Responsible, userId: str(f, "userId"), dueDays: str(f, "dueDays") || "0",
  }), t("Saved."));
}
export async function deletePlanStepAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deletePlanStep(s, str(f, "id")), t("Deleted."));
}
/** Launch one plan on the ticked employees (bound to the plan id on the list page). */
export async function launchPlanBulk(planId: string, ids: string[]): Promise<Result> {
  const s = await requireSession();
  const r = await runBulk(ids, (id) => launchPlan(s, planId, id));
  revalidatePath("/hr", "layout");
  return r;
}
/** Launch a plan from an employee's record. */
export async function launchPlanAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const id = str(f, "employeeId");
  return run(async () => {
    const r = await launchPlan(s, str(f, "planId"), id);
    revalidatePath(`/hr/employees/${id}`);
    return r;
  }, t("Plan launched."));
}

/** Approve the ticked requests (each goes one step further: the approver's yes, or HR's). */
export async function approveLeaveBulk(ids: string[]): Promise<Result> {
  const s = await requireSession();
  const r = await runBulk(ids, (id) => decideLeave(s, id, "approve"));
  revalidatePath("/hr", "layout");
  return r;
}
export async function saveMandatoryDayAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveMandatoryDay(s, { id: str(f, "id") || undefined, name: str(f, "name"), dateFrom: str(f, "dateFrom"), dateTo: str(f, "dateTo") || undefined, departmentId: str(f, "departmentId"), color: Number(str(f, "color") || 1) }), t("Saved."));
}
export async function deleteMandatoryDayAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteMandatoryDay(s, str(f, "id")), t("Deleted."));
}
