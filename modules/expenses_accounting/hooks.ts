import { onEvent } from "@/platform/events";
import { UserError } from "@/platform/errors";
import { postSystemEntryTx, settingsTx } from "../accounting/service";
import { rootOutletId } from "@/platform/org/outlets";

interface Approved { expenseId: string; number: string; amount: string; date: string; description: string; categoryName: string; employeeName: string; payer?: "employee" | "company" }
interface Paid { expenseId: string; number: string; amount: string; date: string; journalId: string | null; employeeName: string }

// Approving a claim books the cost and what the company now owes the employee. When the company paid (its card or bank), the money has already
// left the bank, so the cost is booked against the bank and nothing is owed.
onEvent<Approved>("expenses.expense.approved", "expenses_accounting", async (tx, ctx, p) => {
  const s = await settingsTx(tx);
  const cost = s.purchase_expense;
  const company = p.payer === "company";
  const other = company ? s.bank : s.crew_payable;
  if (!cost || !other) throw new UserError(company ? "The expense and bank accounts aren't set. Check Accounting settings." : "The expense and staff payable accounts aren't set. Check Accounting settings.");
  const entry = await postSystemEntryTx(tx, ctx, {
    journalCode: "PUR", outletId: await rootOutletId(tx), date: p.date, ref: p.number,
    narration: company ? `Expense ${p.number}: ${p.categoryName}, ${p.employeeName}, paid by the company` : `Expense ${p.number}: ${p.categoryName}, ${p.employeeName}`, sourceType: "expense", sourceId: p.expenseId,
    lines: [{ accountId: cost, debit: p.amount, description: p.description }, { accountId: other, credit: p.amount, description: `${p.employeeName} ${p.number}` }],
  });
  await tx.query("UPDATE expense SET move_id = $2 WHERE id = $1", [p.expenseId, entry.id]);
});

// Paying the employee back moves the money out of the bank or cash and clears what was owed.
onEvent<Paid>("expenses.expense.paid", "expenses_accounting", async (tx, ctx, p) => {
  const s = await settingsTx(tx);
  const owed = s.crew_payable;
  if (!owed) throw new UserError("The staff payable account isn't set. Check Accounting settings.");
  const j = p.journalId ? (await tx.query("SELECT code, kind, default_account_id FROM journal WHERE id = $1 AND is_active", [p.journalId])).rows[0] : (await tx.query("SELECT code, kind, default_account_id FROM journal WHERE kind = 'bank' AND is_active ORDER BY code LIMIT 1")).rows[0];
  if (!j || (j.kind !== "bank" && j.kind !== "cash")) throw new UserError("Choose a bank or cash journal to pay from.");
  const money = j.default_account_id ?? (j.kind === "bank" ? s.bank : s.cash);
  if (!money) throw new UserError("The bank or cash account isn't set. Check Accounting settings.");
  const entry = await postSystemEntryTx(tx, ctx, {
    journalCode: j.code, outletId: await rootOutletId(tx), date: p.date, ref: p.number, narration: `Paid back ${p.employeeName} for expense ${p.number}`, sourceType: "expense_payment", sourceId: p.expenseId,
    lines: [{ accountId: owed, debit: p.amount, description: `${p.employeeName} ${p.number}` }, { accountId: money, credit: p.amount, description: p.number }],
  });
  await tx.query("UPDATE expense SET payment_move_id = $2 WHERE id = $1", [p.expenseId, entry.id]);
});
