import { listRecurring } from "@modules/accounting/extras";
import { listAccounts, listJournals } from "@modules/accounting/service";
import { catalogue } from "@modules/index";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { outletChoices } from "@/platform/org/outlets";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { createRecurringAction, toggleRecurringAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";
const right = { textAlign: "right" } as const;

const FREQ: Record<string, string> = { monthly: "Monthly", weekly: "Weekly", quarterly: "Quarterly", yearly: "Yearly" };

export default async function Recurring() {
  const s = await requireSession();
  const t = await getT();
  const rows = await orNotFound(listRecurring(s));
  const canEdit = await userCan(s, "accounting.recurring", "create");
  const [accounts, journals, outlets] = canEdit ? await Promise.all([listAccounts(s), listJournals(s), outletChoices(s, catalogue, "accounting.move", "create")]) : [[], [], []];
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Recurring entries") }]} />
      <p className="lead">{t("An entry that repeats (rent, a subscription, a monthly accrual). Meloo creates it on each date, as a draft for you to check or already posted. If a period is locked it waits and tells you why.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Name")}</th><th>{t("Every")}</th><th style={right}>{t("Amount")}</th><th>{t("Next")}</th><th>{t("Kind")}</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.name} {!r.is_active && <span className="badge">{t("off")}</span>}{r.last_error && <div className="badge bad">{r.last_error}</div>}</td>
              <td>{t(FREQ[r.frequency] ?? r.frequency)}</td><td className="num" style={right}>{r.total}</td><td>{r.next_date}{r.end_date && ` (${t("until {date}", { date: r.end_date })})`}</td><td>{r.auto_post ? t("Posted") : t("Draft")}</td>
              <td>{canEdit && <form action={toggleRecurringAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="active" value={r.is_active ? "no" : "yes"} /><button className="btn ghost" type="submit">{r.is_active ? t("Pause") : t("Resume")}</button></form>}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">{t("Nothing recurring yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canEdit && (
        <div className="card" style={{ maxWidth: 480, marginTop: 16 }}>
          <h3>{t("New recurring entry")}</h3>
          <Form action={createRecurringAction} submit={t("Save")}>
            <label>{t("Name")}<input name="name" required placeholder={t("Office rent")} /></label>
            <label>{t("Debit account")}<select name="debitAccountId">{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
            <label>{t("Credit account")}<select name="creditAccountId">{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
            <label>{t("Amount")}<input name="amount" inputMode="decimal" required /></label>
            <label>{t("Journal")}<select name="journalId">{journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
            <label>{t("Outlet")}<select name="outletId">{outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <label>{t("Repeats")}<select name="frequency"><option value="monthly">{t("Monthly")}</option><option value="weekly">{t("Weekly")}</option><option value="quarterly">{t("Quarterly")}</option><option value="yearly">{t("Yearly")}</option></select></label>
            <label>{t("First date")}<input type="date" name="firstDate" required /></label>
            <label>{t("Last date (optional)")}<input type="date" name="endDate" /></label>
            <label className="checks"><span><input type="checkbox" name="autoPost" /> {t("Post it automatically (otherwise it waits as a draft)")}</span></label>
          </Form>
        </div>
      )}
    </main>
  );
}
