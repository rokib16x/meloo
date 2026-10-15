import { listAccounts } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { addAccountAction, toggleAccountAction } from "../actions";

export const dynamic = "force-dynamic";

const SUBTYPE: Record<string, string> = { receivable: "Receivable", payable: "Payable", bank: "Bank", cash: "Cash", tax: "Tax", stock: "Stock", fixed: "Fixed asset" };
const TYPE: Record<string, string> = { asset: "Asset", liability: "Liability", equity: "Equity", income: "Income", expense: "Expense" };

export default async function AccountsPage() {
  const s = await requireSession();
  const t = await getT();
  const accounts = await orNotFound(listAccounts(s, true));
  const canEdit = await userCan(s, "accounting.account", "configure");
  return (
    <main>
      <h1>{t("Chart of accounts")}</h1>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Code")}</th><th>{t("Name")}</th><th>{t("Type")}</th><th>{t("Status")}</th><th /></tr></thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.id}>
                <td className="mono">{a.code}</td><td>{a.name}</td><td>{t(TYPE[a.type] ?? a.type)}{a.subtype ? ` · ${t(SUBTYPE[a.subtype] ?? a.subtype)}` : ""}</td>
                <td>{a.is_active ? <span className="badge ok">{t("Active")}</span> : <span className="badge bad">{t("Off")}</span>}</td>
                <td>{canEdit && <Form action={toggleAccountAction} submit={a.is_active ? t("Switch off") : t("Switch on")} className=""><input type="hidden" name="id" value={a.id} />{!a.is_active && <input type="hidden" name="active" value="yes" />}</Form>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <>
          <h2>{t("Add an account")}</h2>
          <div className="card" style={{ maxWidth: 480 }}>
            <Form action={addAccountAction} submit={t("Add account")}>
              <label>{t("Code")}<input name="code" required /></label>
              <label>{t("Name")}<input name="name" required /></label>
              <label>{t("Type")}<select name="type"><option value="asset">{t("Asset")}</option><option value="liability">{t("Liability")}</option><option value="equity">{t("Equity")}</option><option value="income">{t("Income")}</option><option value="expense">{t("Expense")}</option></select></label>
              <label>{t("Special purpose")}<select name="subtype"><option value="">{t("None")}</option><option value="receivable">{t("Receivable (customers)")}</option><option value="payable">{t("Payable (suppliers)")}</option><option value="bank">{t("Bank")}</option><option value="cash">{t("Cash")}</option><option value="tax">{t("Tax")}</option><option value="stock">{t("Stock")}</option><option value="fixed">{t("Fixed asset")}</option></select></label>
            </Form>
          </div>
        </>
      )}
    </main>
  );
}
