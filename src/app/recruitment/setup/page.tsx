import { listStages } from "@modules/recruitment/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deleteStageAction, saveStageAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function RecruitmentSetup() {
  const s = await requireSession();
  const t = await getT();
  const [stages, canEdit] = await orNotFound(Promise.all([listStages(s), userCan(s, "recruitment.stage", "write")]));
  return (
    <main style={{ maxWidth: 760 }}>
      <ControlPanel crumbs={[{ label: t("Recruitment"), href: "/recruitment" }, { label: t("Setup") }]} />
      <h2>{t("Stages")}</h2>
      <p className="muted">{t("An applicant moves through these in order. Exactly one stage should be the hired stage: people reach it with the Hire button.")}</p>
      <ul className="plain">{stages.map((x) => (
        <li key={x.id}>{canEdit ? <Form action={saveStageAction} submit={t("Save")} className="inline-row"><input type="hidden" name="id" value={x.id} /><input name="name" defaultValue={x.name} required /><input name="seq" type="number" defaultValue={x.seq} style={{ width: 80 }} /><label className="inline"><input type="checkbox" name="isHired" defaultChecked={x.is_hired} /> {t("Hired stage")}</label></Form> : x.name}
          {canEdit && <Form action={deleteStageAction} submit={t("Delete")} className=""><input type="hidden" name="id" value={x.id} /></Form>}</li>
      ))}</ul>
      {canEdit && <div className="card"><Form action={saveStageAction} submit={t("Add a stage")}><label>{t("Name")}<input name="name" required /></label><label className="inline"><input type="checkbox" name="isHired" /> {t("Hired stage")}</label></Form></div>}
    </main>
  );
}
