"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createExpense, decideExpense, deleteExpense, payExpense, saveCategory, submitExpense, updateExpense } from "@modules/expenses/service";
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
  revalidatePath("/expenses", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

export async function createExpenseAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  const r = await run(async () => { id = (await createExpense(s, { categoryId: str(f, "categoryId"), description: str(f, "description"), expenseDate: str(f, "expenseDate"), amount: str(f, "amount"), employeeId: str(f, "employeeId") })).id; }, "");
  if (r && !r.ok) return r;
  redirect(`/expenses/${id}`);
}
export async function saveExpenseAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateExpense(s, str(f, "id"), { categoryId: str(f, "categoryId"), description: str(f, "description"), expenseDate: str(f, "expenseDate"), amount: str(f, "amount") }), t("Saved."));
}
export async function submitExpenseAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => submitExpense(s, str(f, "id")), t("Sent for approval."));
}
export async function decideExpenseAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => decideExpense(s, str(f, "id"), str(f, "decision") === "approve" ? "approve" : "refuse", str(f, "note")), t("Decision saved."));
}
export async function payExpenseAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => payExpense(s, str(f, "id"), { journalId: str(f, "journalId") || undefined, date: str(f, "date") || undefined }), t("Paid back."));
}
export async function deleteExpenseAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteExpense(s, str(f, "id")), t("Deleted."), "/expenses");
}
export async function saveCategoryAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => saveCategory(s, { id: str(f, "id") || undefined, name: str(f, "name"), isActive: str(f, "id") ? f.get("isActive") === "on" : undefined, maxPerClaim: str(f, "maxPerClaim"), maxPerMonth: str(f, "maxPerMonth"), receiptOver: str(f, "receiptOver") }), t("Saved."));
}
