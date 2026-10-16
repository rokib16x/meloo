"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  addHoliday, cancelLeave, createAllocation, createEmployee, decideLeave, deleteAllocation, deleteDepartment, deleteEmployee, deleteHoliday, deleteJob, requestLeave, saveDepartment, saveJob,
  saveLeaveType, savePrivate, setEmployeeState, setWeekend, updateEmployee, type EmployeeInput,
} from "@modules/hr/service";
import { deleteAccrualPlan, runAccrualsNow, saveAccrualPlan } from "@modules/hr/accrual";
import { addResumeLine, deleteSkill, removeResumeLine, saveSkill, setEmployeeSkill } from "@modules/hr/skills";
import { addAttendance, checkIn, checkOut, deleteAttendance, setWorkHours } from "@modules/hr/attendance";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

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
  return { name: str(f, "name"), userId: str(f, "userId"), jobId: str(f, "jobId"), departmentId: str(f, "departmentId"), managerId: str(f, "managerId"), workEmail: str(f, "workEmail"), workPhone: str(f, "workPhone"), hireDate: str(f, "hireDate") };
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
  return run(() => updateEmployee(s, str(f, "id"), employeeFields(f)), t("Saved."));
}
export async function savePrivateAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => savePrivate(s, str(f, "id"), { birthday: str(f, "birthday"), privateEmail: str(f, "privateEmail"), privatePhone: str(f, "privatePhone"), address: str(f, "address"), nationalId: str(f, "nationalId"), bankAccount: str(f, "bankAccount"), emergencyName: str(f, "emergencyName"), emergencyPhone: str(f, "emergencyPhone"), notes: str(f, "notes") }), t("Saved."));
}
export async function employeeStateAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => setEmployeeState(s, str(f, "id"), str(f, "state") === "left" ? "left" : "active", str(f, "on") || undefined), t("Done."));
}
export async function deleteEmployeeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteEmployee(s, str(f, "id")), t("Deleted."), "/hr");
}

export async function requestLeaveAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => requestLeave(s, { employeeId: str(f, "employeeId"), typeId: str(f, "typeId"), dateFrom: str(f, "dateFrom"), dateTo: str(f, "dateTo") || undefined, halfDay: f.get("halfDay") === "on", reason: str(f, "reason") }), t("Request sent."));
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
  return run(() => saveDepartment(s, { name: str(f, "name") }), t("Saved."));
}
export async function deleteDepartmentAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await deleteDepartment(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/hr", "layout");
}
export async function saveJobAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveJob(s, { name: str(f, "name"), departmentId: str(f, "departmentId") || null }), t("Saved."));
}
export async function deleteJobAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await deleteJob(s, str(f, "id")).catch(() => undefined);
  revalidatePath("/hr", "layout");
}
export async function saveLeaveTypeAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveLeaveType(s, { name: str(f, "name"), paid: f.get("paid") === "on", needsApproval: f.get("needsApproval") === "on", needsAllocation: f.get("needsAllocation") === "on" }), t("Saved."));
}
export async function addHolidayAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => addHoliday(s, { day: str(f, "day"), name: str(f, "name") }), t("Holiday added."));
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
