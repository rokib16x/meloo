import { notFound } from "next/navigation";
import Link from "next/link";
import { getApplicant, listApplicants, listOpenings, listRecruiters, listRefuseReasons, listStages, type KanbanState } from "@modules/recruitment/service";
import { getOffer, listInterviews } from "@modules/recruitment/interviews";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { StatusBar } from "../../ui/page-header";
import { ControlPanel } from "../../ui/kit/control-panel";
import { Chatter } from "../../ui/kit/chatter";
import { ApplicantForm } from "../applicant-form";
import { addInterviewAction, makeOfferAction, offerStateAction, removeInterviewAction, withdrawOfferAction, deleteApplicantAction, hireApplicantAction, moveApplicantAction, refuseApplicantAction, reopenApplicantAction, saveApplicantAction, setKanbanStateAction } from "../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";
import { StatButtons } from "../../ui/kit/stat-buttons";

export const dynamic = "force-dynamic";

export default async function ApplicantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const a = await getApplicant(s, id).catch(() => notFound());
  const [stages, openings, canWork, canHire, canDelete, reasons, users, others] = await Promise.all([
    listStages(s), listOpenings(s), userCan(s, "recruitment.applicant", "write"), userCan(s, "recruitment.applicant", "hire"), userCan(s, "recruitment.applicant", "delete"),
    listRefuseReasons(s).catch(() => []), listRecruiters(s).catch(() => []),
    // Other applications from the same person (same email), as the reference's "Applications" button.
    a.email ? listApplicants(s, { emails: [a.email], pageSize: 20 }).then((r) => r.rows.filter((x) => x.id !== a.id && x.email?.toLowerCase() === a.email!.toLowerCase())).catch(() => []) : Promise.resolve([]),
  ]);
  const KLABEL: Record<KanbanState, string> = { normal: t("In progress"), done: t("Ready for next stage"), waiting: t("Waiting"), blocked: t("Blocked") };
  const [iv, offer] = await Promise.all([listInterviews(s, id).catch(() => null), getOffer(s, id).catch(() => null)]);
  const idField = <input type="hidden" name="id" value={a.id} />;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Job positions"), href: "/recruitment" }, { label: a.opening_name, href: `/recruitment/applications?opening=${a.opening_id}` }, { label: a.name }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canHire && a.state === "active" && <Form action={hireApplicantAction} submit={t("Hire")} className="inline-row">{idField}<input type="date" name="hireDate" defaultValue={new Date().toISOString().slice(0, 10)} aria-label={t("Start date")} /></Form>}
          {canWork && a.state === "active" && (
            <details className="addpop leave-pop"><summary className="btn ghost">{t("Refuse")}</summary>
              <div className="addpop-body"><Form action={refuseApplicantAction} submit={t("Refuse")} tone="ghost">{idField}
                <label>{t("Refuse reason")}<select name="reasonId" defaultValue=""><option value="">{t("Other (write it below)")}</option>{reasons.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
                <label>{t("Note")}<textarea name="reason" rows={2} maxLength={300} /></label>
              </Form></div>
            </details>
          )}
          {canWork && a.state === "refused" && <Form action={reopenApplicantAction} submit={t("Bring back")} className="">{idField}</Form>}
          {canDelete && a.state !== "hired" && <RowMenu><Form action={deleteApplicantAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
        </div>
        {a.state === "refused"
          ? <StatusBar steps={[]} current="" cancelled cancelledLabel={t("Refused")} />
          : canWork && a.state === "active"
            ? <nav className="statusbar stage-pick" aria-label={t("Stage")}>{stages.map((x) => x.id === a.stage_id || x.is_hired
                ? <span key={x.id} className={x.id === a.stage_id ? "now" : undefined}>{x.name}</span>
                : <form key={x.id} action={moveApplicantAction}>{idField}<input type="hidden" name="stageId" value={x.id} /><button type="submit" title={t("Move to {stage}", { stage: x.name })}>{x.name}</button></form>)}</nav>
            : <StatusBar steps={stages.map((x) => ({ key: x.id, label: x.name }))} current={a.stage_id} />}
        </div>
      </ControlPanel>
      <div className="rec">
        <div>
          <div className="rsheet">
            <StatButtons stats={[
              ...(a.employee_id ? [{ label: t("Employee"), count: 1, href: `/hr/employees/${a.employee_id}` }] : []),
              ...(others.length ? [{ label: t("Applications"), count: others.length + 1, href: `/recruitment/applications?f=&s=${encodeURIComponent(`email:${a.email}`)}&view=list` }] : []),
              ...(iv ? [{ label: t("Interviews"), count: iv.summary.interviews, href: "#interviews" }] : []),
            ]} />
            <h1 className="sheet-title"><small>{a.number} · {a.opening_name}</small><span className="app-row">{a.name}
              {canWork && a.state === "active" ? (
                <details className="kdot-pick"><summary className={`kdot ${a.kanban_state}`} aria-label={KLABEL[a.kanban_state]} title={KLABEL[a.kanban_state]} />
                  <div className="kdot-menu">{(Object.keys(KLABEL) as KanbanState[]).map((k) => (
                    <form key={k} action={setKanbanStateAction}>{idField}<input type="hidden" name="state" value={k} /><button type="submit"><i className={`kdot ${k}`} />{KLABEL[k]}</button></form>
                  ))}</div>
                </details>
              ) : null}</span></h1>
            {a.state === "refused" && <p className="note">{t("Refused: {reason}", { reason: a.refuse_reason ?? "" })}</p>}
            {a.state === "hired" && a.employee_id && <p className="note">{t("Hired.")} <Link href={`/hr/employees/${a.employee_id}`}>{t("Employee record")}</Link></p>}
            {a.state === "active" && <p className="muted">{t("In {stage} for {n} day(s).", { stage: a.stage_name, n: a.days_in_stage })} {KLABEL[a.kanban_state]}.</p>}
            {canWork && a.state !== "hired" ? <ApplicantForm action={saveApplicantAction} applicant={a} openings={openings} users={users} submit={t("Save")} /> : (
              <dl className="kv">
                <div><dt>{t("Email")}</dt><dd>{a.email ?? "—"}</dd></div>
                <div><dt>{t("Phone")}</dt><dd>{a.phone ?? "—"}</dd></div>
                <div><dt>{t("Recruiter")}</dt><dd>{a.recruiter_name ?? "—"}</dd></div>
                <div><dt>{t("Tags")}</dt><dd>{a.tags.join(", ") || "—"}</dd></div>
                {a.notes && <div><dt>{t("Notes")}</dt><dd>{a.notes}</dd></div>}
              </dl>
            )}
          </div>
          <h2>{t("Offer")}</h2>
          <div className="card">
            {offer ? (
              <>
                <p><b>{offer.salary}</b> {t("a month")} · <span className={`badge ${offer.state === "accepted" ? "ok" : offer.state === "declined" ? "bad" : offer.state === "sent" ? "warn" : "info"}`}>{{ draft: t("Draft"), sent: t("Sent"), accepted: t("Accepted"), declined: t("Declined") }[offer.state]}</span>{offer.on ? <span className="muted"> · {t("sent on {date}", { date: offer.on })}</span> : null}</p>
                {canWork && a.state === "active" && (
                  <div className="toolbar">
                    {offer.state === "draft" && <Form action={offerStateAction} submit={t("Mark as sent")} className="">{idField}<input type="hidden" name="state" value="sent" /></Form>}
                    {offer.state === "sent" && <><Form action={offerStateAction} submit={t("They accepted")} className="">{idField}<input type="hidden" name="state" value="accepted" /></Form><Form action={offerStateAction} submit={t("They declined")} className="">{idField}<input type="hidden" name="state" value="declined" /></Form></>}
                    {offer.state === "declined" && <Form action={offerStateAction} submit={t("Back to draft")} className="">{idField}<input type="hidden" name="state" value="draft" /></Form>}
                    {offer.state !== "accepted" && <Form action={withdrawOfferAction} submit={t("Withdraw the offer")} className="">{idField}</Form>}
                  </div>
                )}
              </>
            ) : <p className="muted">{t("No offer yet.")}</p>}
            {canWork && a.state === "active" && offer?.state !== "accepted" && (
              <Form action={makeOfferAction} submit={offer ? t("Change the offer") : t("Make an offer")} className="inline-row">{idField}<input name="salary" inputMode="decimal" required placeholder={t("Monthly salary")} defaultValue={offer?.salary ?? a.expected_salary ?? ""} aria-label={t("Monthly salary")} /></Form>
            )}
          </div>
          {iv && (
            <>
              <h2 id="interviews">{t("Interviews")}</h2>
              <div className="card">
                {iv.summary.interviews > 0 && <p><b>{iv.summary.average}</b> / 5 · {t("{n} interviews", { n: iv.summary.interviews })} · {t("{hire} hire, {maybe} maybe, {no} no", { hire: iv.summary.hire, maybe: iv.summary.maybe, no: iv.summary.no })}</p>}
                <ul className="plain">{iv.rows.map((i) => (
                  <li key={i.id}><b>{i.interviewer_name}</b> · {i.held_on} · {"★".repeat(i.rating)}{"☆".repeat(5 - i.rating)} · <span className={`badge ${i.recommendation === "hire" ? "ok" : i.recommendation === "no" ? "bad" : "warn"}`}>{{ hire: t("Hire"), maybe: t("Maybe"), no: t("No") }[i.recommendation]}</span>
                    {i.strengths && <div className="muted">+ {i.strengths}</div>}{i.concerns && <div className="muted">− {i.concerns}</div>}
                    {canWork && (i.interviewer_id === s.userId || canDelete) && <form action={removeInterviewAction} style={{ display: "inline" }}><input type="hidden" name="interviewId" value={i.id} /><button className="btn ghost small" aria-label={t("Remove")} title={t("Remove")}>×</button></form>}</li>
                ))}</ul>
                {iv.rows.length === 0 && <p className="muted">{t("No interviews recorded yet.")}</p>}
                {canWork && a.state !== "refused" && (
                  <details><summary>{t("Add my scorecard")}</summary>
                    <Form action={addInterviewAction} submit={t("Save")}>
                      {idField}
                      <label>{t("Date")}<input type="date" name="heldOn" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
                      <label>{t("Rating")}<select name="rating" defaultValue="3"><option value="1">1 ★</option><option value="2">2 ★★</option><option value="3">3 ★★★</option><option value="4">4 ★★★★</option><option value="5">5 ★★★★★</option></select></label>
                      <label>{t("My recommendation")}<select name="recommendation" defaultValue="maybe"><option value="hire">{t("Hire")}</option><option value="maybe">{t("Maybe")}</option><option value="no">{t("No")}</option></select></label>
                      <label>{t("Strengths")}<textarea name="strengths" rows={2} maxLength={1000} /></label>
                      <label>{t("Concerns")}<textarea name="concerns" rows={2} maxLength={1000} /></label>
                    </Form>
                  </details>
                )}
              </div>
            </>
          )}
        </div>
        <Chatter session={s} entity="recruitment.applicant" recordId={id} />
      </div>
    </main>
  );
}
