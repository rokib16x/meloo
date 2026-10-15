import { addDimensionValue, getLockDate, getSettings, listAccounts, listDimensions, listJournals } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { addDimensionAction, addJournalAction, addValueAction, lockAction, setSettingAction } from "../actions";

export const dynamic = "force-dynamic";

const PURPOSE: Record<string, string> = {
  receivable: "Customers owe us", payable: "We owe suppliers", stock: "Stock value", cogs: "Cost of goods sold", goods_received_not_billed: "Goods received, not yet billed",
  vat_output: "VAT we charge (payable)", vat_input: "VAT we pay (receivable)", sales_income: "Sales income", stock_adjustment: "Stock counts and wastage", bank: "Bank", cash: "Cash",
  customer_advance: "Customer advances", retained_earnings: "Retained earnings",
};

export default async function AccountingSettings() {
  const s = await requireSession();
  const [accounts, settings, journals, dims, lock, canConfigure, canLock] = await orNotFound(
    Promise.all([listAccounts(s), getSettings(s), listJournals(s), listDimensions(s), getLockDate(s), userCan(s, "accounting.account", "configure"), userCan(s, "accounting.move", "lock")]),
  );
  void addDimensionValue;
  return (
    <main style={{ maxWidth: 760 }}>
      <h1>Accounting settings</h1>

      <h2>Close the books</h2>
      <p className="lead">Entries dated on or before this day can no longer be posted. It can only move forward. Currently: <strong>{lock ?? "nothing closed"}</strong>.</p>
      {canLock && <div className="card"><Form action={lockAction} submit="Close the books"><label>Close up to and including<input type="date" name="date" required /></label></Form></div>}

      <h2>Tag categories</h2>
      <p className="muted">Tags split profit by business line, vehicle, cold room, project, and so on. Every ledger line can carry one tag per category.</p>
      {dims.map((d) => (
        <div className="card" key={d.id} style={{ marginBottom: 12 }}>
          <strong>{d.name}</strong> <span className="muted mono">{d.key}</span>
          <div className="chips" style={{ margin: "8px 0" }}>{d.values.map((v) => <span className="chip" key={v.id}>{v.name}</span>)}{d.values.length === 0 && <span className="muted">No tags yet</span>}</div>
          {canConfigure && (
            <Form action={addValueAction} submit="Add tag" className="">
              <input type="hidden" name="dimensionKey" value={d.key} />
              <div className="toolbar"><input name="code" placeholder="Code" required style={{ width: 120 }} /><input name="name" placeholder="Name" required /></div>
            </Form>
          )}
        </div>
      ))}
      {canConfigure && (
        <div className="card"><Form action={addDimensionAction} submit="Add category"><label>Key (lower case)<input name="key" required placeholder="vehicle" /></label><label>Name<input name="name" required placeholder="Vehicle" /></label></Form></div>
      )}

      <h2>Default accounts</h2>
      <p className="muted">Where the system posts automatically.</p>
      <div className="scroll"><table className="data"><tbody>
        {Object.entries(PURPOSE).map(([key, label]) => (
          <tr key={key}>
            <td>{label}</td>
            <td>
              {canConfigure ? (
                <Form action={setSettingAction} submit="Save" className="">
                  <input type="hidden" name="key" value={key} />
                  <div className="toolbar" style={{ margin: 0 }}><select name="accountId" defaultValue={settings[key]}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
                </Form>
              ) : (accounts.find((a) => a.id === settings[key])?.name)}
            </td>
          </tr>
        ))}
      </tbody></table></div>

      <h2>Journals</h2>
      <div className="chips">{journals.map((j) => <span className="chip" key={j.id}>{j.code} · {j.name}</span>)}</div>
      {canConfigure && <div className="card" style={{ marginTop: 12 }}><Form action={addJournalAction} submit="Add journal"><label>Code (2 to 8 letters)<input name="code" required /></label><label>Name<input name="name" required /></label><label>Kind<select name="kind"><option value="general">General</option><option value="sales">Sales</option><option value="purchase">Purchase</option><option value="bank">Bank</option><option value="cash">Cash</option></select></label></Form></div>}
    </main>
  );
}
