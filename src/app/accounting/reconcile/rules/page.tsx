import Link from "next/link";
import { listBankRules } from "@modules/accounting/bankrules";
import { listAccounts } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { orNotFound, userCan } from "../../../ui/can";
import { deleteBankRuleAction, saveBankRuleAction, toggleBankRuleAction } from "../../actions";
import { AddDialog, DeleteForm, RowMenu } from "@/app/ui/kit/dialogs";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function BankRules() {
  const s = await requireSession();
  const t = await getT();
  const [rules, accounts, canEdit] = await orNotFound(Promise.all([listBankRules(s), listAccounts(s), userCan(s, "accounting.bank", "create")]));
  const dir = (d: string) => (d === "in" ? t("Money in") : d === "out" ? t("Money out") : t("Either"));
  return (
    <main>
      <nav className="crumbs" aria-label={t("Breadcrumb")}><Link href="/accounting/reconcile">← {t("Bank reconciliation")}</Link></nav>
      <ControlPanel crumbs={[{ label: t("Bank rules") }]} />
      <p className="lead">{t("When a statement line fits a rule, it can be booked to the rule's account in one click. Automatic rules are applied by “Apply the rules”. The first rule that fits wins, lowest order first.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Order")}</th><th>{t("Rule")}</th><th>{t("When")}</th><th>{t("Book to")}</th><th>{t("How")}</th><th /></tr></thead>
        <tbody>
          {rules.map((r) => (
            <tr key={r.id}>
              <td>{r.seq}</td><td>{r.name} {!r.is_active && <span className="badge">{t("off")}</span>}</td>
              <td>{dir(r.direction)}{r.contains ? ` · “${r.contains}”` : ""}{r.amount_min ? ` · ≥ ${r.amount_min}` : ""}{r.amount_max ? ` · ≤ ${r.amount_max}` : ""}</td>
              <td>{r.account_name}</td><td>{r.is_auto ? t("Automatic") : t("Suggested")}</td>
              <td className="inline-row">{canEdit && <><form action={toggleBankRuleAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="active" value={r.is_active ? "no" : "yes"} /><button className="btn ghost" type="submit">{r.is_active ? t("Turn off") : t("Turn on")}</button></form>
                <RowMenu><DeleteForm action={deleteBankRuleAction} label={t("Delete")} confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={r.id} /></DeleteForm></RowMenu></>}</td>
            </tr>
          ))}
          {rules.length === 0 && <tr><td colSpan={6} className="muted">{t("No rules yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <AddDialog title={t("Add rule")} trigger={t("New")} where="top">
          <Form action={saveBankRuleAction} submit={t("Add rule")}>
            <label>{t("Name")}<input name="name" required placeholder={t("Bank charges")} /></label>
            <label>{t("Money")}<select name="direction"><option value="any">{t("Either")}</option><option value="in">{t("Money in")}</option><option value="out">{t("Money out")}</option></select></label>
            <label>{t("Description or reference contains")}<input name="contains" placeholder="SERVICE CHARGE" /></label>
            <label>{t("Smallest amount")}<input name="amountMin" inputMode="decimal" /></label>
            <label>{t("Largest amount")}<input name="amountMax" inputMode="decimal" /></label>
            <label>{t("Book to account")}<select name="accountId">{accounts.filter((a) => a.subtype !== "bank" && a.is_active).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
            <label>{t("Entry label (optional)")}<input name="label" /></label>
            <label>{t("Order")}<input name="seq" type="number" defaultValue={10} /></label>
            <label className="inline"><input type="checkbox" name="isAuto" /> {t("Apply automatically")}</label>
          </Form>
        </AddDialog>
      )}
    </main>
  );
}
