"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { confirmRun, createContract, createRun, deleteAdjustment, deleteComponent, deleteRun, endContract, payRun, recomputeRun, saveAdjustment, saveComponent, setAdjustmentState } from "@modules/payroll/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { failure, type Result } from "../ui/result";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const isRedirect = (e: unknown) => (e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT");

async function run(work: () => Promise<unknown>, ok: string): Promise<Result> {
  try {
    await work();
  } catch (e) {
    if (isRedirect(e)) throw e;
    return failure(e);
  }
  revalidatePath("/payroll", "layout");
  return { ok: true, message: ok };
}

export async function createRunAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  try {
    id = (await createRun(s, str(f, "month"))).id;
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/payroll", "layout");
  redirect(`/payroll/runs/${id}`);
}
export async function recomputeRunAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => recomputeRun(s, str(f, "id")), t("Worked out again."));
}
export async function confirmRunAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => confirmRun(s, str(f, "id")), t("Confirmed."));
}
export async function payRunAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => payRun(s, str(f, "id"), { journalId: str(f, "journalId") || undefined, date: str(f, "date") || undefined }), t("Paid."));
}
export async function deleteRunAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const r = await run(() => deleteRun(s, str(f, "id")), "");
  if (r && !r.ok) return r;
  redirect("/payroll/runs");
}
export async function createContractAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const ids = f.getAll("componentId").map(String);
  const vals = f.getAll("componentValue").map(String);
  const lines = ids.flatMap((componentId, i) => (componentId && vals[i]?.trim() ? [{ componentId, value: vals[i]!.trim() }] : []));
  return run(() => createContract(s, { employeeId: str(f, "employeeId"), basic: str(f, "basic"), startDate: str(f, "startDate"), endDate: str(f, "endDate"), note: str(f, "note"), overtimeMultiplier: str(f, "overtimeMultiplier"), lines }), t("Saved."));
}
export async function endContractAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => endContract(s, str(f, "id"), str(f, "endDate")), t("Saved."));
}
export async function saveComponentAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const calc = str(f, "calc");
  const kind = str(f, "kind");
  return run(() => saveComponent(s, { id: str(f, "id") || undefined, name: str(f, "name"), kind: kind === "deduction" ? "deduction" : "earning", calc: calc === "percent" ? "percent" : "fixed", isActive: str(f, "id") ? f.get("isActive") === "on" : true }), t("Saved."));
}
export async function deleteComponentAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteComponent(s, str(f, "id")), t("Deleted."));
}

// ---------------------------------------------------------------- adjustments

const adjustmentFields = (f: FormData) => ({
  employeeId: str(f, "employeeId"),
  name: str(f, "name"),
  kind: str(f, "kind") as "earning" | "deduction",
  amount: str(f, "amount"),
  startMonth: str(f, "startMonth"),
  recurring: f.get("recurring") === "on",
  total: str(f, "total"),
  note: str(f, "note"),
});

export async function saveAdjustmentAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const id = str(f, "id") || undefined;
  return run(() => saveAdjustment(s, { ...adjustmentFields(f), id }), id ? t("Saved.") : t("Adjustment added."));
}

export async function setAdjustmentStateAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const state = str(f, "state") === "done" ? "done" : "running";
  return run(() => setAdjustmentState(s, str(f, "id"), state), state === "done" ? t("Ended. Later payslips leave it out.") : t("Running again."));
}

export async function deleteAdjustmentAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteAdjustment(s, str(f, "id")), t("Deleted."));
}
