import { listAccounts, listJournals, type Journal } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "@/app/ui/kit/control-panel";
import { AddDialog, EditDialog, RowMenu } from "@/app/ui/kit/dialogs";
import { filterValues, parseSearch, type SearchSpec } from "@/app/ui/kit/search";
import { addJournalAction, chequeLayoutAction, saveJournalAction, setJournalActiveAction } from "../actions";
import { STANDARD_CHEQUE } from "@modules/accounting/setup";

export const dynamic = "force-dynamic";

const KINDS: Journal["kind"][] = ["sales", "purchase", "bank", "cash", "general"];
/** Journals the system posts to by code; they can be renamed but not archived (the service refuses it too). */
const SYSTEM = ["SAL", "PUR", "BNK", "CSH", "GEN", "POS", "STK"];

export default async function JournalsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const KIND: Record<Journal["kind"], string> = { sales: t("Sales"), purchase: t("Purchase"), bank: t("Bank"), cash: t("Cash"), general: t("Miscellaneous") };
  const spec: SearchSpec = {
    filters: [
      { key: "kind:sales", label: t("Sales"), group: "kind" },
      { key: "kind:purchase", label: t("Purchases"), group: "kind" },
      { key: "kind:liquidity", label: t("Bank and cash"), group: "kind" },
      { key: "kind:general", label: t("Miscellaneous"), group: "kind" },
      { key: "archived:yes", label: t("Archived"), group: "archived" },
    ],
    groupBy: [],
    fields: [],
    dates: [],
    views: ["list"],
  };
  const base = "/accounting/journals";
  const state = parseSearch(spec, sp);
  const [journals, accounts, canConfigure] = await Promise.all([orNotFound(listJournals(s, { includeArchived: true })), orNotFound(listAccounts(s)), userCan(s, "accounting.account", "configure")]);
  const kinds = filterValues(state, "kind").flatMap((k) => (k === "liquidity" ? ["bank", "cash"] : [k]));
  const archived = filterValues(state, "archived").includes("yes");
  const q = state.q.toLowerCase();
  const rows = journals.filter((j) => j.is_active !== archived && (kinds.length === 0 || kinds.includes(j.kind)) && (!q || `${j.code} ${j.name}`.toLowerCase().includes(q)));
  const accountName = (id: string | null) => {
    const a = accounts.find((x) => x.id === id);
    return a ? `${a.code} ${a.name}` : null;
  };
  const moneyAccounts = (kind: Journal["kind"]) =>
    accounts.filter((a) => (kind === "sales" ? a.type === "income" : kind === "purchase" ? a.type === "expense" : a.subtype === kind));
  const accountField = (kind: Journal["kind"], current: string | null) => (
    <label>{kind === "sales" ? t("Default income account") : kind === "purchase" ? t("Default expense account") : t("Account")}
      <select name="defaultAccountId" defaultValue={current ?? ""}>
        <option value="">{kind === "bank" ? t("The company's bank account (from the settings)") : kind === "cash" ? t("The company's cash account (from the settings)") : t("The company's default (from the settings)")}</option>
        {moneyAccounts(kind).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
      </select>
    </label>
  );

  return (
    <main>
      <ControlPanel
        crumbs={[{ label: t("Journals") }]}
        actions={canConfigure && (
          <AddDialog title={t("Add journal")} trigger={t("New")}>
            <Form action={addJournalAction} submit={t("Add journal")}>
              <div className="stack">
                <label>{t("Code (2 to 8 letters)")}<input name="code" required maxLength={8} /></label>
                <label>{t("Name")}<input name="name" required /></label>
                <label>{t("Kind")}<select name="kind" defaultValue="bank">{KINDS.map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</select></label>
                <label>{t("Account (bank and cash only)")}
                  <select name="defaultAccountId" defaultValue="">
                    <option value="">{t("The company's bank or cash account (from the settings)")}</option>
                    {accounts.filter((a) => a.subtype === "bank" || a.subtype === "cash").map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                  </select>
                </label>
                <label>{t("Bank account number (bank only)")}<input name="bankAccount" maxLength={60} /></label>
              </div>
            </Form>
          </AddDialog>
        )}
        search={{ base, spec, state, placeholder: t("Search code or name") }}
      />
      <p className="muted">{t("Entries are numbered per journal. A bank or cash journal can post to its own account, for example a second bank or petty cash at a branch. A sales or purchase journal can name the income or expense account for invoice lines that have none.")}</p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>{t("Code")}</th><th>{t("Name")}</th><th>{t("Kind")}</th><th>{t("Account")}</th><th>{t("Bank account number")}</th><th /></tr></thead>
          <tbody>
            {rows.map((j) => {
              const money = j.kind === "bank" || j.kind === "cash" || j.code === "SAL" || j.code === "PUR";
              return (
                <tr key={j.id}>
                  <td className="num">{j.code}</td>
                  <td>{j.name}</td>
                  <td>{KIND[j.kind]}</td>
                  <td>{money ? accountName(j.default_account_id) ?? <span className="muted">{t("From the settings")}</span> : ""}</td>
                  <td className="num">{j.bank_account ?? ""}</td>
                  <td>
                    {canConfigure && (
                      <RowMenu>
                        <EditDialog title={t("Edit journal")} label={t("Edit")}>
                          <Form action={saveJournalAction} submit={t("Save")}>
                            <input type="hidden" name="id" value={j.id} />
                            <div className="stack">
                              <label>{t("Name")}<input name="name" required defaultValue={j.name} /></label>
                              {money && accountField(j.kind, j.default_account_id)}
                              {j.kind === "bank" && <label>{t("Bank account number")}<input name="bankAccount" maxLength={60} defaultValue={j.bank_account ?? ""} /></label>}
                            </div>
                          </Form>
                        </EditDialog>
                        {j.kind === "bank" && (
                          <EditDialog title={t("Cheque layout for {name}", { name: j.name })} label={t("Cheque layout")}>
                            <p className="muted">{t("Line the printout up with this bank's cheque leaf: where each field goes, in millimetres from the top-left corner. Reset to use the standard cheque.")}</p>
                            <Form action={chequeLayoutAction} submit={t("Save layout")}>
                              <input type="hidden" name="journalId" value={j.id} />
                              <div className="grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
                                {([["date", t("Date")], ["payee", t("Payee")], ["words", t("Amount in words")], ["figures", t("Amount in figures")]] as const).map(([k, label]) => (
                                  <fieldset key={k} style={{ border: 0, padding: 0, margin: 0 }}>
                                    <legend>{label}</legend>
                                    <div className="toolbar" style={{ margin: 0 }}>
                                      <label>{t("From top")}<input name={`${k}Top`} type="number" min={0} max={210} step="0.5" style={{ width: 80 }} defaultValue={Number((j.cheque_layout ?? STANDARD_CHEQUE)[`${k}Top` as keyof typeof STANDARD_CHEQUE] ?? STANDARD_CHEQUE[`${k}Top` as keyof typeof STANDARD_CHEQUE])} /></label>
                                      <label>{t("From left")}<input name={`${k}Left`} type="number" min={0} max={210} step="0.5" style={{ width: 80 }} defaultValue={Number((j.cheque_layout ?? STANDARD_CHEQUE)[`${k}Left` as keyof typeof STANDARD_CHEQUE] ?? STANDARD_CHEQUE[`${k}Left` as keyof typeof STANDARD_CHEQUE])} /></label>
                                    </div>
                                  </fieldset>
                                ))}
                              </div>
                              <label className="checks"><span><input type="checkbox" name="crossing" defaultChecked={(j.cheque_layout?.crossing as boolean | undefined) ?? true} /> {t("Print the A/C Payee crossing")}</span></label>
                            </Form>
                            {j.cheque_layout && (
                              <Form action={chequeLayoutAction} submit={t("Reset to the standard cheque")} tone="ghost">
                                <input type="hidden" name="journalId" value={j.id} /><input type="hidden" name="reset" value="1" />
                              </Form>
                            )}
                          </EditDialog>
                        )}
                        {!SYSTEM.includes(j.code) && (
                          <Form action={setJournalActiveAction} submit={j.is_active ? t("Archive") : t("Restore")} className="" tone="ghost" confirm={j.is_active ? t("Archive this journal? It stops being offered for new payments and entries; its entries stay.") : undefined}>
                            <input type="hidden" name="id" value={j.id} /><input type="hidden" name="active" value={j.is_active ? "0" : "1"} />
                          </Form>
                        )}
                      </RowMenu>
                    )}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("Nothing matches.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
