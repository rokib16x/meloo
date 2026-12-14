import Link from "next/link";
import { addDimensionValue, getLockDate, getSettings, listAccounts, listDimensions, listJournals } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { addDimensionAction, addJournalAction, addValueAction, fiscalYearAction, lockAction, setSettingAction } from "../actions";
import { getFiscalYearEnd } from "@modules/accounting/setup";
import { AddDialog } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

const PURPOSE: Record<string, string> = {
  receivable: "Customers owe us", payable: "We owe suppliers", stock: "Stock value", cogs: "Cost of goods sold", goods_received_not_billed: "Goods received, not yet billed",
  vat_output: "VAT we charge (payable)", vat_input: "VAT we pay (receivable)", vat_settlement: "VAT to settle with the tax office", sales_income: "Sales income", stock_adjustment: "Stock counts and wastage", bank: "Bank", cash: "Cash",
  customer_advance: "Customer advances", retained_earnings: "Retained earnings",
};

export default async function AccountingSettings() {
  const s = await requireSession();
  const t = await getT();
  const [accounts, settings, journals, dims, lock, canConfigure, canLock] = await orNotFound(
    Promise.all([listAccounts(s), getSettings(s), listJournals(s), listDimensions(s), getLockDate(s), userCan(s, "accounting.account", "configure"), userCan(s, "accounting.move", "lock")]),
  );
  void addDimensionValue;
  const fy = await getFiscalYearEnd(s).catch(() => ({ month: 12, day: 31 }));
  const MONTHS = [t("January"), t("February"), t("March"), t("April"), t("May"), t("June"), t("July"), t("August"), t("September"), t("October"), t("November"), t("December")];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Accounting settings") }]} />

      <h2>{t("Close the books")}</h2>
      <p className="lead">{t("Entries dated on or before this day can no longer be posted. It can only move forward.")} {t("Currently:")} <strong>{lock ?? t("nothing closed")}</strong>.</p>
      {canLock && <div className="card"><Form action={lockAction} submit={t("Close the books")}><label>{t("Close up to and including")}<input type="date" name="date" required /></label></Form></div>}

      <h2 id="fiscal-year">{t("Fiscal year")}</h2>
      <p className="muted">{t("The last day of your fiscal year (30 June in Bangladesh). Reports start the year from the day after it.")}</p>
      {canConfigure ? (
        <div className="card"><Form action={fiscalYearAction} submit={t("Save")}>
          <div className="toolbar" style={{ margin: 0 }}>
            <label>{t("Last day")}<input name="day" type="number" min={1} max={31} defaultValue={fy.day} style={{ width: 80 }} /></label>
            <label>{t("Month")}<select name="month" defaultValue={fy.month}>{MONTHS.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}</select></label>
          </div>
        </Form></div>
      ) : <p>{fy.day} {MONTHS[fy.month - 1]}</p>}

      <h2>{t("Tag categories")}</h2>
      <p className="muted">{t("Tags split profit by business line, vehicle, cold room, project, and so on. Every ledger line can carry one tag per category.")}</p>
      {dims.map((d) => (
        <div className="card" key={d.id} style={{ marginBottom: 12 }}>
          <strong>{d.name}</strong> <span className="muted mono">{d.key}</span>
          <div className="chips" style={{ margin: "8px 0" }}>{d.values.map((v) => <span className="chip" key={v.id}>{v.name}</span>)}{d.values.length === 0 && <span className="muted">{t("No tags yet")}</span>}</div>
          {canConfigure && (
            <Form action={addValueAction} submit={t("Add tag")} className="">
              <input type="hidden" name="dimensionKey" value={d.key} />
              <div className="toolbar"><input name="code" placeholder={t("Code")} required style={{ width: 120 }} /><input name="name" placeholder={t("Name")} required /></div>
            </Form>
          )}
        </div>
      ))}
      {canConfigure && (
        <AddDialog title={t("Add category")} trigger={t("Add category")} where="inline"><Form action={addDimensionAction} submit={t("Add category")}><label>{t("Key (lower case)")}<input name="key" required placeholder="vehicle" /></label><label>{t("Name")}<input name="name" required placeholder={t("Vehicle")} /></label></Form></AddDialog>
      )}

      <h2>{t("Default accounts")}</h2>
      <p className="muted">{t("Where the system posts automatically.")}</p>
      <div className="scroll"><table className="data"><tbody>
        {Object.entries(PURPOSE).map(([key, label]) => (
          <tr key={key}>
            <td>{t(label)}</td>
            <td>
              {canConfigure ? (
                <Form action={setSettingAction} submit={t("Save")} className="">
                  <input type="hidden" name="key" value={key} />
                  <div className="toolbar" style={{ margin: 0 }}><select name="accountId" defaultValue={settings[key]}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
                </Form>
              ) : (accounts.find((a) => a.id === settings[key])?.name)}
            </td>
          </tr>
        ))}
      </tbody></table></div>

      <h2>{t("Journals")}</h2>
      <div className="chips">{journals.map((j) => <span className="chip" key={j.id}>{j.code} · {j.name}</span>)}</div>
      <p><Link href="/accounting/journals">{t("Set up journals")}</Link></p>
      {canConfigure && <AddDialog title={t("Add journal")} trigger={t("Add journal")} where="inline"><Form action={addJournalAction} submit={t("Add journal")}><label>{t("Code (2 to 8 letters)")}<input name="code" required /></label><label>{t("Name")}<input name="name" required /></label><label>{t("Kind")}<select name="kind"><option value="general">{t("General")}</option><option value="sales">{t("Sales")}</option><option value="purchase">{t("Purchase")}</option><option value="bank">{t("Bank")}</option><option value="cash">{t("Cash")}</option></select></label></Form></AddDialog>}
    </main>
  );
}
