import { listRefuseReasons, listStages } from "@modules/recruitment/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { StageColor } from "@/app/ui/kit/stage-color";
import { deleteRefuseReasonAction, deleteStageAction, saveRefuseReasonAction, saveStageAction } from "../actions";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function RecruitmentSetup() {
  const s = await requireSession();
  const t = await getT();
  const [stages, canEdit, reasons, canReasons] = await orNotFound(Promise.all([listStages(s), userCan(s, "recruitment.stage", "write"), listRefuseReasons(s, true), userCan(s, "recruitment.refuse_reason", "write")]));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Recruitment"), href: "/recruitment" }, { label: t("Setup") }]} />
      <h2>{t("Stages")}</h2>
      <p className="muted">{t("An applicant moves through these in order. Exactly one stage should be the hired stage: people reach it with the Hire button.")}</p>
      <ul className="plain">{stages.map((x) => (
        <li key={x.id}>{canEdit ? <Form action={saveStageAction} submit={t("Save")} className="inline-row"><input type="hidden" name="id" value={x.id} /><input name="name" defaultValue={x.name} required /><input name="seq" type="number" defaultValue={x.seq} style={{ width: 80 }} /><label className="inline"><input type="checkbox" name="isHired" defaultChecked={x.is_hired} /> {t("Hired stage")}</label><StageColor defaultValue={x.color} /></Form> : x.name}
          {canEdit && <RowMenu><Form action={deleteStageAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={x.id} /></Form></RowMenu>}</li>
      ))}</ul>
      <h2 id="reasons">{t("Refuse reasons")}</h2>
      <p className="muted">{t("Picked when an applicant is turned down, so you can see later why people were refused. Switch a reason off rather than deleting one that was used.")}</p>
      <ul className="plain">{reasons.map((r) => (
        <li key={r.id}>{canReasons ? <Form action={saveRefuseReasonAction} submit={t("Save")} className="inline-row"><input type="hidden" name="id" value={r.id} /><input name="name" defaultValue={r.name} required maxLength={80} aria-label={t("Name")} /><input name="seq" type="number" defaultValue={r.seq} style={{ width: 80 }} aria-label={t("Order")} /><label className="inline"><input type="checkbox" name="isActive" defaultChecked={r.is_active} /> {t("In use")}</label></Form> : r.name}
          {canReasons && <RowMenu><Form action={deleteRefuseReasonAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={r.id} /></Form></RowMenu>}</li>
      ))}</ul>
      {canReasons && <AddDialog title={t("Add a refuse reason")} trigger={t("Add a refuse reason")} where="inline"><Form action={saveRefuseReasonAction} submit={t("Add a refuse reason")}><label>{t("Name")}<input name="name" required maxLength={80} /></label></Form></AddDialog>}
      {canEdit && <AddDialog title={t("Add a stage")} trigger={t("New")} where="top"><Form action={saveStageAction} submit={t("Add a stage")}><label>{t("Name")}<input name="name" required /></label><label className="inline"><input type="checkbox" name="isHired" /> {t("Hired stage")}</label><label>{t("Colour")}<StageColor /></label></Form></AddDialog>}
    </main>
  );
}
