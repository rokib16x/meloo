import Link from "next/link";
import { notFound } from "next/navigation";
import { getSurvey, listQuestions, publicPath } from "@modules/surveys/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deleteSurveyAction, openSurveyAction, saveQuestionsAction, updateSurveyAction } from "../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function SurveyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const sv = await getSurvey(s, id).catch(() => notFound());
  const [qs, canWrite, canDelete] = await Promise.all([listQuestions(s, id), userCan(s, "surveys.survey", "write"), userCan(s, "surveys.survey", "delete")]);
  const base = (process.env.MELOO_BASE_URL ?? "http://localhost:3001").replace(/\/+$/, "");
  const locked = sv.responses > 0;
  const rows = [...qs.map((q) => ({ text: q.text, kind: q.kind, options: q.options.join("\n"), required: q.required })), ...(locked ? [] : [{ text: "", kind: "text", options: "", required: false }, { text: "", kind: "text", options: "", required: false }, { text: "", kind: "text", options: "", required: false }])];
  const idField = <input type="hidden" name="id" value={sv.id} />;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Surveys"), href: "/surveys" }, { label: sv.title }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canWrite && <Form action={openSurveyAction} submit={sv.is_open ? t("Close survey") : t("Open survey")} className="" tone="ghost">{idField}<input type="hidden" name="open" value={sv.is_open ? "no" : "yes"} /></Form>}
          <Link className="btn ghost" href={`/surveys/${sv.id}/results`}>{t("Results ({n})", { n: sv.responses })}</Link>
          {canDelete && <RowMenu><Form action={deleteSurveyAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
        </div>{sv.is_open ? <span className="badge ok">{t("Open")}</span> : <span className="badge">{t("Closed")}</span>}</div>
      </ControlPanel>
      <p className="lead">{sv.is_open ? <>{t("Anyone with this link can answer:")} <code>{base}{publicPath(sv.tenantId, sv.public_token)}</code></> : t("Open the survey to let people answer it through a link.")}</p>
      {canWrite && <div className="card"><Form action={updateSurveyAction} submit={t("Save")}>{idField}<label>{t("Title")}<input name="title" required maxLength={160} defaultValue={sv.title} /></label><label>{t("Description")}<textarea name="description" rows={2} maxLength={2000} defaultValue={sv.description ?? ""} /></label></Form></div>}
      <h2>{t("Questions")}</h2>
      {locked && <p className="note">{t("This survey already has answers, so its questions can't change.")}</p>}
      {canWrite && !locked ? (
        <div className="card"><Form action={saveQuestionsAction} submit={t("Save questions")}>{idField}
          <div className="scroll"><table className="data">
            <thead><tr><th>{t("Question")}</th><th>{t("Answer")}</th><th>{t("Options, one per line")}</th><th>{t("Must answer")}</th></tr></thead>
            <tbody>{rows.map((q, i) => (
              <tr key={i}>
                <td><input name="qText" defaultValue={q.text} maxLength={300} aria-label={t("Question")} /></td>
                <td><select name="qKind" defaultValue={q.kind} aria-label={t("Answer")}><option value="text">{t("Free text")}</option><option value="choice">{t("One choice")}</option><option value="multi">{t("Several choices")}</option><option value="rating">{t("Rating 1 to 5")}</option></select></td>
                <td><textarea name="qOptions" rows={2} defaultValue={q.options} aria-label={t("Options, one per line")} /></td>
                <td><input type="checkbox" name="qRequired" value={String(i)} defaultChecked={q.required} aria-label={t("Must answer")} /></td>
              </tr>
            ))}</tbody>
          </table></div>
        </Form></div>
      ) : (
        <ol>{qs.map((q) => <li key={q.id}>{q.text} <span className="muted">({q.kind}{q.options.length ? `: ${q.options.join(", ")}` : ""}{q.required ? `, ${t("must answer")}` : ""})</span></li>)}</ol>
      )}
    </main>
  );
}
