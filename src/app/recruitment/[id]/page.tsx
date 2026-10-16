import { notFound } from "next/navigation";
import { getApplicant, listOpenings, listStages } from "@modules/recruitment/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { StatusBar } from "../../ui/page-header";
import { ControlPanel } from "../../ui/kit/control-panel";
import { Chatter } from "../../ui/kit/chatter";
import { ApplicantForm } from "../applicant-form";
import { deleteApplicantAction, hireApplicantAction, moveApplicantAction, refuseApplicantAction, reopenApplicantAction, saveApplicantAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function ApplicantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const a = await getApplicant(s, id).catch(() => notFound());
  const [stages, openings, canWork, canHire, canDelete] = await Promise.all([listStages(s), listOpenings(s), userCan(s, "recruitment.applicant", "write"), userCan(s, "recruitment.applicant", "hire"), userCan(s, "recruitment.applicant", "delete")]);
  const idField = <input type="hidden" name="id" value={a.id} />;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Recruitment"), href: "/recruitment" }, { label: a.number }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canHire && a.state === "active" && <Form action={hireApplicantAction} submit={t("Hire")} className="inline-row">{idField}<input type="date" name="hireDate" defaultValue={new Date().toISOString().slice(0, 10)} aria-label={t("Start date")} /></Form>}
          {canWork && a.state === "active" && <Form action={refuseApplicantAction} submit={t("Refuse")} className="inline-row">{idField}<input name="reason" placeholder={t("Reason")} required /></Form>}
          {canWork && a.state === "refused" && <Form action={reopenApplicantAction} submit={t("Bring back")} className="">{idField}</Form>}
          {canDelete && a.state !== "hired" && <Form action={deleteApplicantAction} submit={t("Delete")} className="">{idField}</Form>}
        </div><StatusBar steps={stages.map((x) => ({ key: x.id, label: x.name }))} current={a.stage_id} /></div>
      </ControlPanel>
      <p className="lead"><strong>{a.name}</strong> · {a.opening_name}{a.recruiter_name ? ` · ${a.recruiter_name}` : ""}</p>
      {a.state === "refused" && <p><span className="badge bad">{t("Refused")}</span> {a.refuse_reason}</p>}
      {a.state === "hired" && a.employee_id && <p><span className="badge ok">{t("Hired")}</span> <a href={`/hr/employees/${a.employee_id}`}>{t("Employee record")}</a></p>}
      {canWork && a.state === "active" && (
        <div className="toolbar">{stages.filter((x) => !x.is_hired && x.id !== a.stage_id).map((x) => <form key={x.id} action={moveApplicantAction}>{idField}<input type="hidden" name="stageId" value={x.id} /><button className="btn ghost small" type="submit">{t("Move to {stage}", { stage: x.name })}</button></form>)}</div>
      )}
      <div className="rec">
        <div>{canWork && a.state !== "hired" ? <div className="card"><ApplicantForm action={saveApplicantAction} applicant={a} openings={openings} submit={t("Save")} /></div> : <p className="muted">{a.notes}</p>}</div>
        <Chatter session={s} entity="recruitment.applicant" recordId={id} />
      </div>
    </main>
  );
}
