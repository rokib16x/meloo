import Link from "next/link";
import { listAccounts } from "@modules/accounting/service";
import { listAccountTags } from "@modules/accounting/setup";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { addAccountAction, addAccountTagAction, setAccountTagsAction, toggleAccountAction } from "../actions";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

const SUBTYPE: Record<string, string> = { receivable: "Receivable", payable: "Payable", bank: "Bank", cash: "Cash", tax: "Tax", stock: "Stock", fixed: "Fixed asset" };
const TYPE: Record<string, string> = { asset: "Asset", liability: "Liability", equity: "Equity", income: "Income", expense: "Expense" };

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ tag?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const all = await orNotFound(listAccounts(s, true));
  const tags = await listAccountTags(s).catch(() => []);
  const tagsOf = (id: string) => tags.filter((x) => x.accounts.includes(id));
  const chosen = tags.find((x) => x.id === sp.tag);
  const accounts = chosen ? all.filter((a) => chosen.accounts.includes(a.id)) : all;
  const canEdit = await userCan(s, "accounting.account", "configure");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Chart of accounts") }]} />
      {tags.length > 0 && (
        <div className="chips" style={{ marginBottom: 12 }}>
          <Link className={`chip-btn${chosen ? "" : " on"}`} href="/accounting/accounts">{t("All accounts")}</Link>
          {tags.filter((x) => x.is_active).map((x) => <Link key={x.id} className={`chip-btn${chosen?.id === x.id ? " on" : ""}`} href={`/accounting/accounts?tag=${x.id}`}>{x.name} ({x.accounts.length})</Link>)}
        </div>
      )}
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Code")}</th><th>{t("Name")}</th><th>{t("Type")}</th><th>{t("Tags")}</th><th>{t("Status")}</th><th /></tr></thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.id}>
                <td className="mono">{a.code}</td><td>{a.name}</td><td>{t(TYPE[a.type] ?? a.type)}{a.subtype ? ` · ${t(SUBTYPE[a.subtype] ?? a.subtype)}` : ""}</td>
                <td><div className="chips">{tagsOf(a.id).map((x) => <span className="chip" key={x.id}>{x.name}</span>)}</div></td>
                <td>{a.is_active ? <span className="badge ok">{t("Active")}</span> : <span className="badge bad">{t("Off")}</span>}</td>
                <td>{canEdit && <RowMenu>
                  <Form action={toggleAccountAction} submit={a.is_active ? t("Switch off") : t("Switch on")} className="" tone="ghost"><input type="hidden" name="id" value={a.id} />{!a.is_active && <input type="hidden" name="active" value="yes" />}</Form>
                  {tags.length > 0 && (
                    <AddDialog title={t("Tags of {name}", { name: `${a.code} ${a.name}` })} trigger={t("Tags")} where="inline" tone="ghost">
                      <Form action={setAccountTagsAction} submit={t("Save tags")}>
                        <input type="hidden" name="accountId" value={a.id} />
                        {tags.filter((x) => x.is_active || x.accounts.includes(a.id)).map((x) => <label className="checks" key={x.id}><span><input type="checkbox" name="tagId" value={x.id} defaultChecked={x.accounts.includes(a.id)} /> {x.name}</span></label>)}
                      </Form>
                    </AddDialog>
                  )}
                </RowMenu>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <>
          <h2>{t("Add an account")}</h2>
          <AddDialog title={t("Add account")} trigger={t("New")} where="top">
            <Form action={addAccountAction} submit={t("Add account")}>
              <label>{t("Code")}<input name="code" required /></label>
              <label>{t("Name")}<input name="name" required /></label>
              <label>{t("Type")}<select name="type"><option value="asset">{t("Asset")}</option><option value="liability">{t("Liability")}</option><option value="equity">{t("Equity")}</option><option value="income">{t("Income")}</option><option value="expense">{t("Expense")}</option></select></label>
              <label>{t("Special purpose")}<select name="subtype"><option value="">{t("None")}</option><option value="receivable">{t("Receivable (customers)")}</option><option value="payable">{t("Payable (suppliers)")}</option><option value="bank">{t("Bank")}</option><option value="cash">{t("Cash")}</option><option value="tax">{t("Tax")}</option><option value="stock">{t("Stock")}</option><option value="fixed">{t("Fixed asset")}</option></select></label>
            </Form>
          </AddDialog>
          <AddDialog title={t("New account tag")} trigger={t("New account tag")} where="inline" tone="ghost">
            <Form action={addAccountTagAction} submit={t("Add tag")}>
              <label>{t("Name")}<input name="name" required maxLength={60} placeholder={t("e.g. Operating, Financing")} /></label>
            </Form>
          </AddDialog>
        </>
      )}
    </main>
  );
}
