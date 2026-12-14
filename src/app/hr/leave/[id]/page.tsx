import Link from "next/link";
import { notFound } from "next/navigation";
import { listLeave, type LeaveRow } from "@modules/hr/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { userCan } from "../../../ui/can";
import { ControlPanel } from "../../../ui/kit/control-panel";
import { Chatter } from "../../../ui/kit/chatter";
import { Attachments } from "../../../ui/attachments";
import { StatusBar } from "../../../ui/page-header";
import { cancelLeaveAction, decideLeaveAction } from "../../actions";
import { leaveColor } from "../colors";

export const dynamic = "force-dynamic";

/** One time off request: who, what, when, its approval steps, a supporting document and the conversation. */
export default async function LeaveRecord({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = await requireSession();
  const t = await getT();
  const l = (await listLeave(s, { id, pageSize: 1 }).catch(() => ({ rows: [] as LeaveRow[] }))).rows[0];
  if (!l) notFound();
  const [canDecide, hr] = await Promise.all([userCan(s, "hr.leave", "approve"), userCan(s, "hr.leave", "validate")]);
  const STATE: Record<LeaveRow["state"], string> = { requested: t("To approve"), second: t("Second approval"), approved: t("Approved"), refused: t("Refused"), cancelled: t("Cancelled") };
  const steps: Record<LeaveRow["approval"], string> = { none: t("No approval needed"), manager: t("The time-off approver"), hr: t("HR"), both: t("The time-off approver, then HR") };
  const today = new Date().toISOString().slice(0, 10);
  const mine = l.user_id === s.userId;
  const open = l.state === "requested" || l.state === "second";
  const mayDecide = canDecide && !mine && open && (l.state === "requested" ? hr || (l.approval !== "hr" && l.approver_id === s.userId) : hr);
  const mayCancel = (open || l.state === "approved") && (hr || (mine && (open || l.date_from >= today)));
  const idField = <input type="hidden" name="id" value={l.id} />;
  const flow = (["requested", "second", "approved"] as const).filter((x) => x !== "second" || l.approval === "both");
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Time off"), href: "/hr/leave" }, { label: t("Requests"), href: "/hr/leave/requests" }, { label: l.number }]}>
        <div className="rec-head no-print">
          <div className="toolbar">
            {mayDecide && <Form action={decideLeaveAction} submit={l.state === "second" ? t("Validate") : t("Approve")} className="">{idField}<input type="hidden" name="decision" value="approve" /></Form>}
            {mayDecide && (
              <details className="addpop leave-pop"><summary className="btn ghost">{t("Refuse")}</summary>
                <div className="addpop-body"><Form action={decideLeaveAction} submit={t("Refuse")} tone="ghost">{idField}<input type="hidden" name="decision" value="refuse" /><label>{t("Why?")}<textarea name="note" rows={2} required maxLength={500} /></label></Form></div>
              </details>
            )}
            {mayCancel && <Form action={cancelLeaveAction} submit={t("Cancel")} className="" tone="ghost" confirm={t("Cancel this time off?")}>{idField}</Form>}
          </div>
          {l.state === "refused" || l.state === "cancelled"
            ? <StatusBar steps={[{ key: l.state, label: STATE[l.state] }]} current={l.state} cancelled />
            : <StatusBar steps={flow.map((x) => ({ key: x, label: STATE[x] }))} current={l.state} />}
        </div>
      </ControlPanel>
      <div className="rec">
      <div>
      <div className="rsheet">
        <h1 className="sheet-title"><small>{l.number}</small><span className="app-row"><i className="lcdot" style={{ background: leaveColor(l.type_color) }} />{l.type_name}</span></h1>
        <div className="panel-cols">
          <dl className="kv">
            <div><dt>{t("Employee")}</dt><dd><Link href={`/hr/employees/${l.employee_id}`}>{l.employee_name}</Link></dd></div>
            <div><dt>{t("Department")}</dt><dd>{l.department_name ?? "—"}</dd></div>
            <div><dt>{t("Dates")}</dt><dd>{l.date_from}{l.date_to !== l.date_from ? ` → ${l.date_to}` : ""}{l.half_day ? ` (${l.half_day_period === "pm" ? t("afternoon") : t("morning")})` : ""}</dd></div>
            <div><dt>{t("Duration")}</dt><dd>{t("{n} day(s)", { n: l.days })}</dd></div>
            <div><dt>{t("Description")}</dt><dd>{l.reason ?? "—"}</dd></div>
          </dl>
          <dl className="kv">
            <div><dt>{t("Who approves")}</dt><dd>{steps[l.approval]}</dd></div>
            <div><dt>{t("Approver")}</dt><dd>{l.approver_name ?? (l.approval === "hr" ? t("HR") : "—")}</dd></div>
            {l.first_approved_at && <div><dt>{t("First approval")}</dt><dd>{l.first_approved_at.slice(0, 16).replace("T", " ")}</dd></div>}
            {l.decided_at && <div><dt>{t("Decided")}</dt><dd>{l.decided_at.slice(0, 16).replace("T", " ")}</dd></div>}
            {l.decision_note && <div><dt>{t("Reason given")}</dt><dd>{l.decision_note}</dd></div>}
          </dl>
        </div>
        {l.needs_document && !l.has_document && <p className="note">{t("This kind of leave expects a supporting document, such as a medical certificate. Add it below.")}</p>}
      </div>
      <Attachments session={s} entity="hr.leave" recordId={l.id} title="Supporting document" />
      </div>
      <Chatter session={s} entity="hr.leave" recordId={l.id} />
      </div>
    </main>
  );
}
