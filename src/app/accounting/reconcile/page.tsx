import { autoMatchAction, importStatementAction, matchAction, unmatchAction } from "../actions";
import { candidatesFor, listBankAccounts, listStatementLines, reconSummary } from "@modules/accounting/bank";
import { requireSession } from "@/platform/auth/next";
import { ImportForm } from "../../ui/import-form";
import { orNotFound, userCan } from "../../ui/can";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

export default async function Reconcile({ searchParams }: { searchParams: Promise<{ account?: string; error?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const accounts = await orNotFound(listBankAccounts(s));
  const account = accounts.find((a) => a.id === sp.account) ?? accounts[0];
  const canEdit = await userCan(s, "accounting.bank", "write");
  const [open, matched, sum] = account ? await Promise.all([listStatementLines(s, account.id, "open"), listStatementLines(s, account.id, "matched"), reconSummary(s, account.id)]) : [[], [], null];
  const cands = new Map(await Promise.all(open.slice(0, 50).map(async (l) => [l.id, await candidatesFor(s, l.id)] as const)));
  return (
    <main>
      <h1>Bank reconciliation</h1>
      <p className="lead">Upload the bank's statement, then match each line to the entry in your books. Lines that match one entry exactly are matched for you; the rest wait for a person.</p>
      {sp.error && <p role="alert" className="badge bad msg">{sp.error}</p>}
      {accounts.length === 0 ? <p className="muted">No bank account yet. Add an account of type bank in Accounts.</p> : (
        <>
          <form className="toolbar" action="/accounting/reconcile">
            <select name="account" defaultValue={account?.id} aria-label="Bank account">{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>
            <button className="btn ghost" type="submit">Show</button>
          </form>
          {sum && (
            <div className="grid" style={{ marginBottom: 16 }}>
              <div className="card"><p className="muted">Books say</p><h3 className="num">{sum.book_balance}</h3></div>
              <div className="card"><p className="muted">Statement lines total</p><h3 className="num">{sum.statement_total}</h3></div>
              <div className="card"><p className="muted">On the statement, not in the books</p><h3 className="num">{sum.unmatched_statement}</h3></div>
              <div className="card"><p className="muted">In the books, not on the statement</p><h3 className="num">{sum.unmatched_book}</h3></div>
            </div>
          )}
          <h2>To match ({open.length})</h2>
          {canEdit && open.length > 0 && account && <form action={autoMatchAction}><input type="hidden" name="accountId" value={account.id} /><button className="btn" type="submit">Match the obvious ones</button></form>}
          <div className="scroll"><table className="data">
            <thead><tr><th>Date</th><th>Description</th><th style={right}>Amount</th><th>Entry in the books</th></tr></thead>
            <tbody>
              {open.map((l) => (
                <tr key={l.id}>
                  <td>{l.line_date}</td><td>{l.description} {l.reference && <span className="muted mono">{l.reference}</span>}</td><td className="num" style={right}>{l.amount}</td>
                  <td>{canEdit && (cands.get(l.id)?.length ? (
                    <form action={matchAction} style={{ display: "flex", gap: 6 }}>
                      <input type="hidden" name="statementLineId" value={l.id} /><input type="hidden" name="accountId" value={account!.id} />
                      <select name="ledgerLineId">{cands.get(l.id)!.map((c) => <option key={c.line_id} value={c.line_id}>{c.number} · {c.move_date}{c.ref ? ` · ${c.ref}` : ""}</option>)}</select>
                      <button className="btn ghost" type="submit">Match</button>
                    </form>
                  ) : <span className="muted">No entry for this amount yet</span>)}</td>
                </tr>
              ))}
              {open.length === 0 && <tr><td colSpan={4} className="muted">Nothing waiting.</td></tr>}
            </tbody>
          </table></div>
          <h2>Matched ({matched.length})</h2>
          <div className="scroll"><table className="data">
            <thead><tr><th>Date</th><th>Description</th><th style={right}>Amount</th><th>Entry</th><th /></tr></thead>
            <tbody>
              {matched.map((l) => (
                <tr key={l.id}>
                  <td>{l.line_date}</td><td>{l.description}</td><td className="num" style={right}>{l.amount}</td><td className="mono">{l.matched_ref}</td>
                  <td>{canEdit && <form action={unmatchAction}><input type="hidden" name="statementLineId" value={l.id} /><button className="btn ghost" type="submit">Undo</button></form>}</td>
                </tr>
              ))}
              {matched.length === 0 && <tr><td colSpan={5} className="muted">Nothing matched yet.</td></tr>}
            </tbody>
          </table></div>
          {canEdit && account && (
            <div className="card" style={{ maxWidth: 560, marginTop: 16 }}>
              <h3>Upload a statement</h3>
              <ImportForm hidden={{ accountId: account.id }} action={importStatementAction} columns="date (YYYY-MM-DD), description, amount (money out is negative); reference is optional" />
            </div>
          )}
        </>
      )}
    </main>
  );
}
