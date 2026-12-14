import Link from "next/link";
import { listSurveys } from "@modules/surveys/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../ui/can";
import { Form } from "../ui/form";
import { ControlPanel } from "../ui/kit/control-panel";
import { createSurveyAction } from "./actions";
import { AddDialog } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function SurveysPage() {
  const s = await requireSession();
  const t = await getT();
  const [rows, canAdd] = await orNotFound(Promise.all([listSurveys(s), userCan(s, "surveys.survey", "create")]));
  const right = { textAlign: "right" } as const;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Surveys") }]} />
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Survey")}</th><th style={right}>{t("Questions")}</th><th style={right}>{t("Answers")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.id}><td><Link href={`/surveys/${r.id}`}>{r.title}</Link></td><td className="num" style={right}>{r.questions}</td><td className="num" style={right}><Link href={`/surveys/${r.id}/results`}>{r.responses}</Link></td><td>{r.is_open ? <span className="badge ok">{t("Open")}</span> : <span className="badge">{t("Closed")}</span>}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={4} className="muted">{t("No surveys yet.")}</td></tr>}
        </tbody>
      </table></div>
      {canAdd && <AddDialog title={t("Create survey")} trigger={t("New")} where="top"><Form action={createSurveyAction} submit={t("Create survey")}><label>{t("Title")}<input name="title" required maxLength={160} /></label><label>{t("Description")}<textarea name="description" rows={2} maxLength={2000} /></label></Form></AddDialog>}
    </main>
  );
}
