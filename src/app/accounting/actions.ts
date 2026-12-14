"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  addDimensionValue, createAccount, createDimension, createJournal, updateJournal, deleteDraftMove, postMove, reverseMove, saveDraftMove, setLockDate, setSetting, updateAccount,
} from "@modules/accounting/service";
import { addCurrency, setCurrencyActive, setRate } from "@modules/accounting/currency";
import { closeFiscalYear, createRecurring, setBudget, setRecurringActive } from "@modules/accounting/extras";
import { autoMatch, importStatement, matchLine, matchMany, unmatchLine } from "@modules/accounting/bank";
import { applyBankRules, bookStatementLine, bookWithRule, deleteBankRule, saveBankRule, setBankRuleActive } from "@modules/accounting/bankrules";
import { cancelDeferral, createDeferral } from "@modules/accounting/deferrals";
import { amendTaxReturn, fileTaxReturn } from "@modules/accounting/tax_return";
import { saveAnalyticModel, setAnalyticModelActive } from "@modules/accounting/analytic";
import { saveProductModel, setProductModelActive } from "@modules/billing/analytic";
import { createAccountTag, setAccountTags, setChequeLayout, setFiscalYearEnd, setMoveReviewed } from "@modules/accounting/setup";
import { confirmLoan, deleteDraftLoan, payLoanInstalments, saveLoan } from "@modules/accounting/loans";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { UserError } from "@/platform/errors";
import { importOutcome } from "../ui/import-outcome";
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
  revalidatePath("/accounting", "layout");
  if (to) redirect(to);
  return { ok: true, message: ok };
}

export async function saveEntryAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  let rows: { accountId: string; partyId?: string; debit: string; credit: string; description?: string; tags?: Record<string, string>; split?: Record<string, { valueId: string; share: string }[]> }[] = [];
  try {
    rows = JSON.parse(str(f, "lines"));
  } catch {
    /* handled by validation */
  }
  let id = str(f, "id");
  const r = await run(async () => {
    const m = await saveDraftMove(s, {
      id,
      journalId: str(f, "journalId"),
      outletId: str(f, "outletId"),
      date: str(f, "date"),
      ref: str(f, "ref"),
      narration: str(f, "narration"),
      lines: rows.map((l) => ({ accountId: l.accountId, partyId: l.partyId || null, debit: l.debit || "0", credit: l.credit || "0", description: l.description, tags: l.tags,
        // Rows of a split left without a tag are dropped; a split with nothing left is no split.
        split: l.split ? Object.fromEntries(Object.entries(l.split).map(([d, parts]) => [d, parts.filter((x) => x.valueId)]).filter(([, parts]) => parts?.length)) : undefined })),
    });
    id = m.id;
  }, t("Draft saved."));
  if (r && !r.ok) return r;
  if (!str(f, "id")) redirect(`/accounting/entries/${id}`);
  return r;
}
export async function postEntryAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => postMove(s, str(f, "id")), t("Entry posted."));
}
export async function deleteEntryAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteDraftMove(s, str(f, "id")), t("Deleted."), "/accounting/entries");
}
export async function reverseEntryAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => reverseMove(s, str(f, "id"), { date: str(f, "date") || undefined }), t("Reversed."));
}

export async function addAccountAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => createAccount(s, { code: str(f, "code"), name: str(f, "name"), type: str(f, "type") as "asset", subtype: (str(f, "subtype") || null) as "bank" | null }), t("Account added."));
}
export async function toggleAccountAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateAccount(s, str(f, "id"), { isActive: f.get("active") === "yes" }), t("Saved."));
}
export async function lockAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => setLockDate(s, str(f, "date")), t("The books are closed up to that date."));
}
export async function addJournalAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => createJournal(s, { code: str(f, "code"), name: str(f, "name"), kind: str(f, "kind") as "general", defaultAccountId: str(f, "defaultAccountId"), bankAccount: str(f, "bankAccount") }), t("Journal added."));
}
export async function saveJournalAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => updateJournal(s, str(f, "id"), { name: str(f, "name"), defaultAccountId: str(f, "defaultAccountId"), bankAccount: str(f, "bankAccount") }), t("Saved."));
}
export async function setJournalActiveAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  const on = str(f, "active") === "1";
  return run(() => updateJournal(s, str(f, "id"), { isActive: on }), on ? t("Restored.") : t("Archived."));
}
export async function addDimensionAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => createDimension(s, { key: str(f, "key"), name: str(f, "name") }), t("Tag category added."));
}
export async function addValueAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => addDimensionValue(s, { dimensionKey: str(f, "dimensionKey"), code: str(f, "code"), name: str(f, "name") }), t("Tag added."));
}
export async function setSettingAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => setSetting(s, str(f, "key"), str(f, "accountId")), t("Saved."));
}

// ---------------------------------------------------------------- bank reconciliation

export async function importStatementAction(_p: unknown, form: FormData) {
  const s = await requireSession();
  const accountId = String(form.get("accountId") ?? "");
  const r = await importOutcome(form, (text) => importStatement(s, accountId, text));
  revalidatePath("/accounting/reconcile");
  return r;
}

export async function autoMatchAction(form: FormData): Promise<void> {
  const s = await requireSession();
  await autoMatch(s, String(form.get("accountId") ?? ""));
  revalidatePath("/accounting/reconcile");
}

export async function matchAction(form: FormData): Promise<void> {
  const s = await requireSession();
  const ledger = String(form.get("ledgerLineId") ?? "");
  const account = String(form.get("accountId") ?? "");
  if (ledger) {
    try {
      await matchLine(s, String(form.get("statementLineId") ?? ""), ledger);
    } catch (e) {
      if (e instanceof UserError) redirect(`/accounting/reconcile?account=${encodeURIComponent(account)}&error=${encodeURIComponent(e.message)}`);
      throw e;
    }
  }
  revalidatePath("/accounting/reconcile");
}

export async function matchManyAction(form: FormData): Promise<void> {
  const s = await requireSession();
  const account = String(form.get("accountId") ?? "");
  try {
    await matchMany(s, String(form.get("statementLineId") ?? ""), form.getAll("ledgerLineIds").map(String));
  } catch (e) {
    if (e instanceof UserError) redirect(`/accounting/reconcile?account=${encodeURIComponent(account)}&error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  revalidatePath("/accounting/reconcile");
}

export async function unmatchAction(form: FormData): Promise<void> {
  const s = await requireSession();
  await unmatchLine(s, String(form.get("statementLineId") ?? ""));
  revalidatePath("/accounting/reconcile");
}

// ---------------------------------------------------------------- budgets and recurring entries

export async function setBudgetAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await setBudget(s, { accountId: str(f, "accountId"), fromMonth: str(f, "fromMonth"), toMonth: str(f, "toMonth"), amount: str(f, "amount") });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/accounting/budget");
  return { ok: true, message: t("Budget saved.") };
}

export async function createRecurringAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  const amount = str(f, "amount");
  try {
    await createRecurring(s, {
      name: str(f, "name"), journalId: str(f, "journalId"), outletId: str(f, "outletId"), frequency: str(f, "frequency") as "monthly", firstDate: str(f, "firstDate"), endDate: str(f, "endDate"),
      autoPost: f.get("autoPost") === "on",
      lines: [{ accountId: str(f, "debitAccountId"), debit: amount, credit: "0" }, { accountId: str(f, "creditAccountId"), debit: "0", credit: amount }],
    });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/accounting/recurring");
  return { ok: true, message: t("Saved. It runs on its own from the first date.") };
}

export async function toggleRecurringAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await setRecurringActive(s, str(f, "id"), str(f, "active") === "yes");
  revalidatePath("/accounting/recurring");
}

export async function closeYearAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    const r = await closeFiscalYear(s, { yearEnd: str(f, "yearEnd"), lockBooks: f.get("lockBooks") === "on" });
    revalidatePath("/accounting", "layout");
    return { ok: true, message: t("Year closed. Profit moved to retained earnings: {profit}.", { profit: r.profit }) };
  } catch (e) {
    return failure(e);
  }
}

export async function addCurrencyAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await addCurrency(s, { code: str(f, "code"), name: str(f, "name"), symbol: str(f, "symbol") });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/accounting/currencies");
  return { ok: true, message: t("Currency added. Now give it a rate.") };
}
export async function setRateAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await setRate(s, { code: str(f, "code"), date: str(f, "date"), rate: str(f, "rate") });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/accounting/currencies");
  return { ok: true, message: t("Rate saved.") };
}
export async function toggleCurrencyAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await setCurrencyActive(s, str(f, "code"), str(f, "active") === "yes");
  revalidatePath("/accounting/currencies");
}

/** The buttons on the bank reconciliation screen that book a line straight to an account. A failure is shown at the top of the page. */
async function back(work: () => Promise<unknown>, account: string): Promise<void> {
  const s = await requireSession();
  void s;
  let error = "";
  try {
    await work();
  } catch (e) {
    error = failure(e)?.message ?? "";
  }
  revalidatePath("/accounting/reconcile");
  redirect(`/accounting/reconcile?account=${encodeURIComponent(account)}${error ? `&error=${encodeURIComponent(error)}` : ""}`);
}
export async function bookLineAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await back(() => bookStatementLine(s, str(f, "statementLineId"), { accountId: str(f, "bookAccountId"), label: str(f, "label") }), str(f, "accountId"));
}
export async function bookWithRuleAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await back(() => bookWithRule(s, str(f, "statementLineId"), str(f, "ruleId")), str(f, "accountId"));
}
export async function applyRulesAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await back(() => applyBankRules(s, str(f, "accountId")), str(f, "accountId"));
}
export async function saveBankRuleAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  return run(
    () => saveBankRule(s, { name: str(f, "name"), seq: str(f, "seq") ? Number(str(f, "seq")) : 10, direction: (["in", "out"].includes(str(f, "direction")) ? str(f, "direction") : "any") as "in" | "out" | "any", contains: str(f, "contains"), amountMin: str(f, "amountMin"), amountMax: str(f, "amountMax"), accountId: str(f, "accountId"), label: str(f, "label"), isAuto: f.get("isAuto") === "on" }),
    t("Rule added."),
  );
}
export async function toggleBankRuleAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await setBankRuleActive(s, str(f, "id"), str(f, "active") === "yes");
  revalidatePath("/accounting/reconcile/rules");
}
export async function deleteBankRuleAction(f: FormData): Promise<void> {
  const s = await requireSession();
  await deleteBankRule(s, str(f, "id"));
  revalidatePath("/accounting/reconcile/rules");
}

// ---------------------------------------------------------------- deferrals

export async function createDeferralAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await createDeferral(s, { name: String(f.get("name") ?? ""), kind: String(f.get("kind")) === "expense" ? "expense" : "revenue", total: String(f.get("total") ?? ""), startMonth: `${String(f.get("startMonth") ?? "")}-01`, months: Number(f.get("months") ?? 0), balanceAccountId: String(f.get("balanceAccountId") ?? ""), plAccountId: String(f.get("plAccountId") ?? ""), ref: String(f.get("ref") ?? "") });
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/accounting/deferrals");
  return { ok: true, message: t("Saved.") };
}
export async function cancelDeferralAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  try {
    await cancelDeferral(s, String(f.get("id") ?? ""));
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/accounting/deferrals");
  return { ok: true, message: t("Cancelled.") };
}

export async function fileTaxReturnAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => fileTaxReturn(s, { from: str(f, "from"), to: str(f, "to"), lock: f.get("lock") === "on" }), t("VAT return filed."), "/accounting/tax-returns");
}

export async function saveAnalyticModelAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  let distribution: { valueId: string; share: string }[] = [];
  try {
    distribution = JSON.parse(str(f, "distribution"));
  } catch {
    /* handled by validation */
  }
  return run(() => saveAnalyticModel(s, { dimensionId: str(f, "dimensionId"), accountId: str(f, "accountId"), partyId: str(f, "partyId"), distribution: distribution.filter((x) => x.valueId || x.share) }), t("Model added. New lines it matches are tagged from now on."));
}
export async function setAnalyticModelActiveAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  const on = str(f, "active") === "1";
  return run(() => setAnalyticModelActive(s, str(f, "id"), on), on ? t("Turned on.") : t("Turned off."));
}

export async function saveProductModelAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  let distribution: { valueId: string; share: string }[] = [];
  try {
    distribution = JSON.parse(str(f, "distribution"));
  } catch {
    /* handled by validation */
  }
  return run(() => saveProductModel(s, { dimensionId: str(f, "dimensionId"), productId: str(f, "productId"), distribution: distribution.filter((x) => x.valueId || x.share) }), t("Model added. New lines it matches are tagged from now on."));
}
export async function setProductModelActiveAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  const on = str(f, "active") === "1";
  return run(() => setProductModelActive(s, str(f, "id"), on), on ? t("Turned on.") : t("Turned off."));
}

export async function amendTaxReturnAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => amendTaxReturn(s, str(f, "id")), t("Amended return filed."), "/accounting/tax-returns");
}

export async function addAccountTagAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => createAccountTag(s, str(f, "name")), t("Tag added."));
}
export async function setAccountTagsAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => setAccountTags(s, str(f, "accountId"), f.getAll("tagId").map(String)), t("Tags saved."));
}
export async function fiscalYearAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => setFiscalYearEnd(s, { month: Number(str(f, "month")), day: Number(str(f, "day")) }), t("Saved."));
}
export async function reviewMoveAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  const on = str(f, "reviewed") === "1";
  return run(() => setMoveReviewed(s, str(f, "id"), on), on ? t("Marked as reviewed.") : t("Review mark taken off."));
}
export async function chequeLayoutAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  const keys = ["dateTop", "dateLeft", "payeeTop", "payeeLeft", "wordsTop", "wordsLeft", "figuresTop", "figuresLeft"] as const;
  const reset = f.get("reset") === "1";
  return run(
    () => setChequeLayout(s, str(f, "journalId"), reset ? null : { ...Object.fromEntries(keys.map((k) => [k, str(f, k)])), crossing: f.get("crossing") === "on" } as never),
    reset ? t("Back to the standard layout.") : t("Cheque layout saved."),
  );
}
export async function saveLoanAction(_p: Result, f: FormData): Promise<Result> {
  const s = await requireSession();
  const t = await getT();
  let id = str(f, "id");
  const r = await run(async () => {
    id = (await saveLoan(s, {
      id: id || undefined, name: str(f, "name"), partyId: str(f, "partyId"), amount: str(f, "amount"), rate: str(f, "rate") || "0", months: Number(str(f, "months")),
      receivedOn: str(f, "receivedOn"), firstDue: str(f, "firstDue"), journalId: str(f, "journalId"), loanAccountId: str(f, "loanAccountId"), interestAccountId: str(f, "interestAccountId"), outletId: str(f, "outletId"),
    })).id;
  }, t("Loan saved."));
  if (r && !r.ok) return r;
  if (!str(f, "id")) redirect(`/accounting/loans/${id}`);
  return r;
}
export async function confirmLoanAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => confirmLoan(s, str(f, "id"), { bookReceipt: f.get("bookReceipt") === "on" }), t("Loan confirmed. Its schedule is fixed."));
}
export async function payLoanAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  let paid = 0;
  const r = await run(async () => { paid = (await payLoanInstalments(s, str(f, "id"), { upTo: str(f, "upTo") || undefined })).paid; }, "");
  return r?.ok ? { ok: true, message: t("{n} instalments booked.", { n: paid }) } : r;
}
export async function deleteLoanAction(_p: Result, f: FormData) {
  const s = await requireSession();
  const t = await getT();
  return run(() => deleteDraftLoan(s, str(f, "id")), t("Loan deleted."), "/accounting/loans");
}
