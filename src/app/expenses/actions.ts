"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createExpense, decideExpense, deleteExpense, payExpense, resetExpense, saveCategory, splitExpense, submitExpense, updateExpense } from "@modules/expenses/service";
import { runBulk } from "../ui/bulk";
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

const claimFields = (f: FormData) => ({
  categoryId: str(f, "categoryId"), description: str(f, "description"), expenseDate: str(f, "expenseDate"), amount: str(f, "amount"), quantity: str(f, "quantity"),
  payer: str(f, "payer") === "company" ? ("company" as const) : ("employee" as const), notes: f.has("notes") ? str(f, "notes") : undefined,
});

export async function createExpenseAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  let id = "";
  const r = await run(async () => { id = (await createExpense(s, { ...claimFields(f), employeeId: str(f, "employeeId") })).id; }, "");
  if (r && !r.ok) return r;
  redirect(`/expenses/${id}`);
}
export async function saveExpenseAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateExpense(s, str(f, "id"), claimFields(f)), t("Saved."));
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
  return run(() => saveCategory(s, {
    id: str(f, "id") || undefined, name: str(f, "name"), isActive: str(f, "id") ? f.get("isActive") === "on" : undefined, maxPerClaim: str(f, "maxPerClaim"), maxPerMonth: str(f, "maxPerMonth"), receiptOver: str(f, "receiptOver"),
    ...(f.has("unitCost") ? { unitCost: str(f, "unitCost"), unitLabel: str(f, "unitLabel"), code: str(f, "code"), guideline: str(f, "guideline") } : {}),
  }), t("Saved."));
}

export async function resetExpenseAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(() => resetExpense(s, str(f, "id")), t("Back to draft."));
}
/** Parts come as repeated amount / categoryId / description fields, one set per row; empty rows are skipped. */
export async function splitExpenseAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const amounts = f.getAll("partAmount").map(String);
  const cats = f.getAll("partCategory").map(String);
  const descs = f.getAll("partDescription").map(String);
  const parts = amounts.map((amount, i) => ({ amount: amount.trim(), categoryId: cats[i] || undefined, description: descs[i] || undefined })).filter((p) => p.amount);
  return run(() => splitExpense(s, str(f, "id"), parts), t("Split into {n} claims.", { n: parts.length }));
}

const bulk = async (ids: string[], work: (s: Awaited<ReturnType<typeof requireSession>>, id: string) => Promise<unknown>) => {
  const s = await requireSession();
  const r = await runBulk(ids, (id) => work(s, id));
  revalidatePath("/expenses", "layout");
  return r;
};
export async function submitExpenseBulk(ids: string[]): Promise<Result> { return bulk(ids, (s, id) => submitExpense(s, id)); }
export async function approveExpenseBulk(ids: string[]): Promise<Result> { return bulk(ids, (s, id) => decideExpense(s, id, "approve")); }
export async function payExpenseBulk(ids: string[]): Promise<Result> { return bulk(ids, (s, id) => payExpense(s, id)); }
