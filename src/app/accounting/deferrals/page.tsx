import { deferralSchedule, listDeferrals } from "@modules/accounting/deferrals";
import { listAccounts } from "@modules/accounting/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { orNotFound, userCan } from "../../ui/can";
import { cancelDeferralAction, createDeferralAction } from "../actions";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function DeferralsPage() {
  const s = await requireSession();
  const t = await getT();
  const [rows, canEdit] = await orNotFound(Promise.all([listDeferrals(s), userCan(s, "accounting.deferral", "create")]));
  const accounts = canEdit ? await listAccounts(s) : [];
  const schedules = new Map(await Promise.all(rows.filter((r) => r.state === "active").map(async (r) => [r.id, await deferralSchedule(s, r.id)] as const)));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Deferrals") }]} />
      <p className="lead">{t("Money received for the future (deferred revenue) or paid ahead (prepaid expense) is booked to a balance sheet account first, then recognised in the profit and loss month by month. Enter what was booked and Meloo posts each month once it has ended.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Name")}</th><th>{t("Kind")}</th><th className="num">{t("Total")}</th><th className="num">{t("Recognised")}</th><th className="num">{t("Remaining")}</th><th>{t("Months")}</th><th>{t("Status")}</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.name}<br /><span className="muted">{r.balance_account} → {r.pl_account}</span>{r.last_error && <><br /><span className="badge bad">{r.last_error}</span></>}</td>
              <td>{r.kind === "revenue" ? t("Deferred revenue") : t("Prepaid expense")}</td><td className="num">{r.total}</td><td className="num">{r.recognised}</td><td className="num">{r.remaining}</td>
              <td>{r.recognised_count}/{r.months} · {r.start_month.slice(0, 7)}</td><td><span className={`badge ${r.state === "active" ? "ok" : ""}`}>{r.state === "active" ? t("Running") : r.state === "done" ? t("Finished") : t("Cancelled")}</span></td>
              <td>{canEdit && r.state === "active" && <Form action={cancelDeferralAction} submit={t("Stop")} className="" tone="ghost"><input type="hidden" name="id" value={r.id} /></Form>}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={8} className="muted">{t("No deferrals yet.")}</td></tr>}
        </tbody>
      </table></div>
      {rows.filter((r) => schedules.has(r.id)).map((r) => (
        <details key={r.id} style={{ marginTop: 8 }}><summary>{t("Schedule of {name}", { name: r.name })}</summary>
          <table className="data"><thead><tr><th>{t("Month")}</th><th>{t("Booked on")}</th><th className="num">{t("Amount")}</th><th /></tr></thead>
            <tbody>{schedules.get(r.id)!.map((l) => <tr key={l.seq}><td>{l.month.slice(0, 7)}</td><td>{l.date}</td><td className="num">{l.amount}</td><td>{l.done ? <span className="badge ok">{t("Booked")}</span> : ""}</td></tr>)}</tbody></table>
        </details>
      ))}
      {canEdit && (
        <div className="card" style={{ maxWidth: 560, marginTop: 16 }}><h3>{t("Add a deferral")}</h3>
          <Form action={createDeferralAction} submit={t("Add deferral")}>
            <label>{t("Name")}<input name="name" required maxLength={120} /></label>
            <label>{t("Kind")}<select name="kind"><option value="revenue">{t("Deferred revenue (received in advance)")}</option><option value="expense">{t("Prepaid expense (paid in advance)")}</option></select></label>
            <label>{t("Amount")}<input name="total" inputMode="decimal" required /></label>
            <label>{t("First month")}<input name="startMonth" type="month" required defaultValue={new Date().toISOString().slice(0, 7)} /></label>
            <label>{t("Number of months")}<input name="months" type="number" min={2} max={120} defaultValue={12} required /></label>
            <label>{t("Account the money sits in (liability for revenue, asset for expense)")}<select name="balanceAccountId">{accounts.filter((a) => a.type === "liability" || a.type === "asset").map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
            <label>{t("Income or expense account it is recognised in")}<select name="plAccountId">{accounts.filter((a) => a.type === "income" || a.type === "expense").map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></label>
            <label>{t("Reference")}<input name="ref" maxLength={120} /></label>
          </Form>
        </div>
      )}
    </main>
  );
}
