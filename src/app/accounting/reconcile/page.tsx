import Link from "next/link";
import { applyRulesAction, autoMatchAction, bookLineAction, bookWithRuleAction, importStatementAction, matchAction, matchManyAction, unmatchAction } from "../actions";
import { suggestedRule } from "@modules/accounting/bankrules";
import { listAccounts } from "@modules/accounting/service";
import { candidatesFor, listBankAccounts, listStatementLines, reconSummary, suggestCombination } from "@modules/accounting/bank";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { ImportForm } from "../../ui/import-form";
import { orNotFound, userCan } from "../../ui/can";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Reconcile({ searchParams }: { searchParams: Promise<{ account?: string; error?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const accounts = await orNotFound(listBankAccounts(s));
  const account = accounts.find((a) => a.id === sp.account) ?? accounts[0];
  const canEdit = await userCan(s, "accounting.bank", "write");
  const [open, matched, sum] = account ? await Promise.all([listStatementLines(s, account.id, "open"), listStatementLines(s, account.id, "matched"), reconSummary(s, account.id)]) : [[], [], null];
  const cands = new Map(await Promise.all(open.slice(0, 50).map(async (l) => [l.id, await candidatesFor(s, l.id)] as const)));
  const suggestions = new Map(await Promise.all(open.slice(0, 50).filter((l) => !cands.get(l.id)?.length).map(async (l) => [l.id, await suggestedRule(s, l.id).catch(() => null)] as const)));
  const chart = canEdit ? (await listAccounts(s).catch(() => [])).filter((a) => a.subtype !== "bank" && a.is_active) : [];
  const combos = new Map(await Promise.all(open.slice(0, 20).filter((l) => !cands.get(l.id)?.length).map(async (l) => [l.id, await suggestCombination(s, l.id).catch(() => null)] as const)));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Bank reconciliation") }]} />
      <p className="lead">{t("Upload the bank's statement, then match each line to the entry in your books. Lines that match one entry exactly are matched for you; the rest wait for a person.")}</p>
      {sp.error && <p role="alert" className="badge bad msg">{sp.error}</p>}
      {accounts.length === 0 ? <p className="muted">{t("No bank account yet. Add an account of type bank in Accounts.")}</p> : (
        <>
          <form className="toolbar" action="/accounting/reconcile">
            <select name="account" defaultValue={account?.id} aria-label={t("Bank account")}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>
            <button className="btn ghost" type="submit">{t("Show")}</button>
          </form>
          {sum && (
            <div className="grid" style={{ marginBottom: 16 }}>
              <div className="card"><p className="muted">{t("Books say")}</p><h3 className="num">{sum.book_balance}</h3></div>
              <div className="card"><p className="muted">{t("Statement lines total")}</p><h3 className="num">{sum.statement_total}</h3></div>
              <div className="card"><p className="muted">{t("On the statement, not in the books")}</p><h3 className="num">{sum.unmatched_statement}</h3></div>
              <div className="card"><p className="muted">{t("In the books, not on the statement")}</p><h3 className="num">{sum.unmatched_book}</h3></div>
            </div>
          )}
          <h2>{t("To match ({count})", { count: open.length })}</h2>
          <div className="toolbar">
            {canEdit && open.length > 0 && account && <form action={autoMatchAction}><input type="hidden" name="accountId" value={account.id} /><button className="btn" type="submit">{t("Match the obvious ones")}</button></form>}
            {canEdit && open.length > 0 && account && <form action={applyRulesAction}><input type="hidden" name="accountId" value={account.id} /><button className="btn ghost" type="submit">{t("Apply the rules")}</button></form>}
            <Link href="/accounting/reconcile/rules">{t("Bank rules")}</Link>
          </div>
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Date")}</th><th>{t("Description")}</th><th style={right}>{t("Amount")}</th><th>{t("Entry in the books")}</th></tr></thead>
            <tbody>
              {open.map((l) => (
                <tr key={l.id}>
                  <td>{l.line_date}</td><td>{l.description} {l.reference && <span className="muted mono">{l.reference}</span>}</td><td className="num" style={right}>{l.amount}</td>
                  <td>{canEdit && (cands.get(l.id)?.length ? (
                    <form action={matchAction} style={{ display: "flex", gap: 6 }}>
                      <input type="hidden" name="statementLineId" value={l.id} /><input type="hidden" name="accountId" value={account!.id} />
                      <select name="ledgerLineId">{cands.get(l.id)!.map((c) => <option key={c.line_id} value={c.line_id}>{c.number} · {c.move_date}{c.ref ? ` · ${c.ref}` : ""}</option>)}</select>
                      <button className="btn ghost" type="submit">{t("Match")}</button>
                    </form>
                  ) : combos.get(l.id) ? (
                    <form action={matchManyAction} style={{ display: "grid", gap: 4 }}>
                      <input type="hidden" name="statementLineId" value={l.id} /><input type="hidden" name="accountId" value={account!.id} />
                      <span className="muted">{t("Together these {count} entries make this amount:", { count: combos.get(l.id)!.length })}</span>
                      {combos.get(l.id)!.map((c) => <label key={c.line_id}><input type="checkbox" name="ledgerLineIds" value={c.line_id} defaultChecked /> {c.number} · {c.move_date} · {c.amount}</label>)}
                      <button className="btn ghost" type="submit">{t("Match them all")}</button>
                    </form>
                  ) : <span className="muted">{t("No entry for this amount yet")}</span>)}
                    {canEdit && !cands.get(l.id)?.length && (
                      <div style={{ marginTop: 6, display: "grid", gap: 4 }}>
                        {suggestions.get(l.id) && (
                          <form action={bookWithRuleAction} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                            <input type="hidden" name="statementLineId" value={l.id} /><input type="hidden" name="accountId" value={account!.id} /><input type="hidden" name="ruleId" value={suggestions.get(l.id)!.id} />
                            <span className="muted">{t("Rule “{rule}”: book to {account}", { rule: suggestions.get(l.id)!.name, account: suggestions.get(l.id)!.account_name })}</span>
                            <button className="btn" type="submit">{t("Book it")}</button>
                          </form>
                        )}
                        <form action={bookLineAction} style={{ display: "flex", gap: 6 }}>
                          <input type="hidden" name="statementLineId" value={l.id} /><input type="hidden" name="accountId" value={account!.id} />
                          <select name="bookAccountId" aria-label={t("Book to account")}>{chart.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>
                          <button className="btn ghost" type="submit">{t("Book to this account")}</button>
                        </form>
                      </div>
                    )}</td>
                </tr>
              ))}
              {open.length === 0 && <tr><td colSpan={4} className="muted">{t("Nothing waiting.")}</td></tr>}
            </tbody>
          </table></div>
          <h2>{t("Matched ({count})", { count: matched.length })}</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Date")}</th><th>{t("Description")}</th><th style={right}>{t("Amount")}</th><th>{t("Entry")}</th><th /></tr></thead>
            <tbody>
              {matched.map((l) => (
                <tr key={l.id}>
                  <td>{l.line_date}</td><td>{l.description}</td><td className="num" style={right}>{l.amount}</td><td className="mono">{l.matched_ref}</td>
                  <td>{canEdit && <form action={unmatchAction}><input type="hidden" name="statementLineId" value={l.id} /><button className="btn ghost" type="submit">{t("Undo")}</button></form>}</td>
                </tr>
              ))}
              {matched.length === 0 && <tr><td colSpan={5} className="muted">{t("Nothing matched yet.")}</td></tr>}
            </tbody>
          </table></div>
          {canEdit && account && (
            <div className="card" style={{ maxWidth: 560, marginTop: 16 }}>
              <h3>{t("Upload a statement")}</h3>
              <ImportForm hidden={{ accountId: account.id }} action={importStatementAction} columns={t("date (YYYY-MM-DD), description, amount (money out is negative); reference is optional")} />
            </div>
          )}
        </>
      )}
    </main>
  );
}
