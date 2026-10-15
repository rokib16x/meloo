import { listAccounts } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { addAccountAction, toggleAccountAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function AccountsPage() {
  const s = await requireSession();
  const accounts = await orNotFound(listAccounts(s, true));
  const canEdit = await userCan(s, "accounting.account", "configure");
  return (
    <main>
      <h1>Chart of accounts</h1>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Code</th><th>Name</th><th>Type</th><th>Status</th><th /></tr></thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.id}>
                <td className="mono">{a.code}</td><td>{a.name}</td><td>{a.type}{a.subtype ? ` · ${a.subtype}` : ""}</td>
                <td>{a.is_active ? <span className="badge ok">Active</span> : <span className="badge bad">Off</span>}</td>
                <td>{canEdit && <Form action={toggleAccountAction} submit={a.is_active ? "Switch off" : "Switch on"} className=""><input type="hidden" name="id" value={a.id} />{!a.is_active && <input type="hidden" name="active" value="yes" />}</Form>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <>
          <h2>Add an account</h2>
          <div className="card" style={{ maxWidth: 480 }}>
            <Form action={addAccountAction} submit="Add account">
              <label>Code<input name="code" required /></label>
              <label>Name<input name="name" required /></label>
              <label>Type<select name="type"><option value="asset">Asset</option><option value="liability">Liability</option><option value="equity">Equity</option><option value="income">Income</option><option value="expense">Expense</option></select></label>
              <label>Special purpose<select name="subtype"><option value="">None</option><option value="receivable">Receivable (customers)</option><option value="payable">Payable (suppliers)</option><option value="bank">Bank</option><option value="cash">Cash</option><option value="tax">Tax</option><option value="stock">Stock</option><option value="fixed">Fixed asset</option></select></label>
            </Form>
          </div>
        </>
      )}
    </main>
  );
}
