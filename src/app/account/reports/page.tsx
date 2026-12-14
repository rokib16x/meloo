import { mySubscriptions, REPORTS } from "@modules/base/reports";
import { requireSession } from "@/platform/auth/next";
import { Form } from "../../ui/form";
import { subscribeAction, unsubscribeAction } from "./actions";
import { getT } from "@/i18n/server";
import { ControlPanel } from "@/app/ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function ReportEmails() {
  const t = await getT();
  const s = await requireSession();
  const mine = await mySubscriptions(s);
  return (
    <main style={{ maxWidth: 640 }}>
      <ControlPanel crumbs={[{ label: t("Reports by email") }]} />
      <p className="lead">{t("Get a report in your inbox every day or every week. It is built from what you are allowed to see.")}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Report")}</th><th>{t("How often")}</th><th>{t("Last sent")}</th><th /></tr></thead>
        <tbody>
          {mine.map((m) => <tr key={m.id}><td>{t(REPORTS[m.report].label)}</td><td>{m.frequency === "daily" ? t("Every day") : m.frequency === "weekly" ? t("Every week") : m.frequency}</td><td>{m.last_sent_at ? m.last_sent_at.slice(0, 16).replace("T", " ") : t("Not yet")}</td><td><form action={unsubscribeAction}><input type="hidden" name="report" value={m.report} /><button className="btn ghost" type="submit">{t("Stop")}</button></form></td></tr>)}
          {mine.length === 0 && <tr><td colSpan={4} className="muted">{t("You do not get any yet.")}</td></tr>}
        </tbody>
      </table></div>
      <div className="card" style={{ marginTop: 16 }}>
        <Form action={subscribeAction} submit={t("Send me this")}>
          <label>{t("Report")}<select name="report">{Object.entries(REPORTS).map(([k, r]) => <option key={k} value={k}>{t(r.label)}: {t(r.about)}</option>)}</select></label>
          <label>{t("How often")}<select name="frequency"><option value="daily">{t("Every day")}</option><option value="weekly">{t("Every week")}</option></select></label>
        </Form>
      </div>
    </main>
  );
}
