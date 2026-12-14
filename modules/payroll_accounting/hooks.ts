import { onEvent } from "@/platform/events";
import { UserError } from "@/platform/errors";
import { rootOutletId } from "@/platform/org/outlets";
import { postSystemEntryTx, settingsTx } from "../accounting/service";

interface Confirmed { runId: string; number: string; month: string; gross: string; deductions: string; net: string }
interface Paid { runId: string; number: string; month: string; net: string; date: string; journalId: string | null }

// Confirming a run books the salary cost, what staff are owed (net) and what was held back from them (deductions).
onEvent<Confirmed>("payroll.run.confirmed", "payroll_accounting", async (tx, ctx, p) => {
  const s = await settingsTx(tx);
  const cost = s.salary_expense;
  const owed = s.crew_payable;
  const held = s.payroll_deductions;
  if (!cost || !owed || !held) throw new UserError("The salary expense, staff payable and payroll deductions accounts aren't set. Check Accounting settings.");
  const entry = await postSystemEntryTx(tx, ctx, {
    journalCode: "GEN", outletId: await rootOutletId(tx), date: `${p.month.slice(0, 7)}-28`, ref: p.number, narration: `Payroll ${p.number} for ${p.month.slice(0, 7)}`, sourceType: "payroll_run", sourceId: p.runId,
    lines: [{ accountId: cost, debit: p.gross, description: p.number }, { accountId: owed, credit: p.net, description: p.number }, { accountId: held, credit: p.deductions, description: p.number }],
  });
  await tx.query("UPDATE pay_run SET move_id = $2 WHERE id = $1", [p.runId, entry.id]);
});

// Paying the staff moves the money out of the bank or cash and clears what was owed.
onEvent<Paid>("payroll.run.paid", "payroll_accounting", async (tx, ctx, p) => {
  const s = await settingsTx(tx);
  const owed = s.crew_payable;
  if (!owed) throw new UserError("The staff payable account isn't set. Check Accounting settings.");
  const j = p.journalId
    ? (await tx.query("SELECT code, kind, default_account_id FROM journal WHERE id = $1 AND is_active", [p.journalId])).rows[0]
    : (await tx.query("SELECT code, kind, default_account_id FROM journal WHERE kind = 'bank' AND is_active ORDER BY code LIMIT 1")).rows[0];
  if (!j || (j.kind !== "bank" && j.kind !== "cash")) throw new UserError("Choose a bank or cash journal to pay from.");
  const money = j.default_account_id ?? (j.kind === "bank" ? s.bank : s.cash);
  if (!money) throw new UserError("The bank or cash account isn't set. Check Accounting settings.");
  const entry = await postSystemEntryTx(tx, ctx, {
    journalCode: j.code, outletId: await rootOutletId(tx), date: p.date, ref: p.number, narration: `Salaries paid for ${p.number}`, sourceType: "payroll_payment", sourceId: p.runId,
    lines: [{ accountId: owed, debit: p.net, description: p.number }, { accountId: money, credit: p.net, description: p.number }],
  });
  await tx.query("UPDATE pay_run SET payment_move_id = $2 WHERE id = $1", [p.runId, entry.id]);
});
