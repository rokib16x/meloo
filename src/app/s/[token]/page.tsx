import { notFound } from "next/navigation";
import { viewPublicSurvey } from "@modules/surveys/service";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { clientAddress } from "@/platform/security/client-address";
import { rateKey, rateLimit } from "@/platform/security/ratelimit";
import { answerSurveyAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function PublicSurveyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getT();
  const v = await rateLimit(rateKey("survey-view", await clientAddress()), { limit: 60, windowSec: 60 });
  if (!v.ok) notFound();
  const sv = await viewPublicSurvey(token).catch(() => null);
  if (!sv) notFound();
  return (
    <main style={{ maxWidth: 620 }}>
      <h1>{sv.title}</h1>
      <p className="lead">{sv.company}</p>
      {sv.description && <p>{sv.description}</p>}
      <div className="card"><Form action={answerSurveyAction} submit={t("Send my answers")}>
        <input type="hidden" name="token" value={token} />
        {sv.questions.map((q) => (
          <fieldset key={q.id}>
            <legend>{q.seq}. {q.text}{q.required ? " *" : ""}</legend>
            {q.kind === "text" && <textarea name={`q:${q.id}`} rows={3} maxLength={2000} />}
            {q.kind === "rating" && [1, 2, 3, 4, 5].map((n) => <label key={n} className="inline"><input type="radio" name={`q:${q.id}`} value={n} /> {n}</label>)}
            {q.kind === "choice" && q.options.map((o) => <label key={o} className="inline"><input type="radio" name={`q:${q.id}`} value={o} /> {o}</label>)}
            {q.kind === "multi" && q.options.map((o) => <label key={o} className="inline"><input type="checkbox" name={`q:${q.id}`} value={o} /> {o}</label>)}
          </fieldset>
        ))}
        <label>{t("Your name (optional)")}<input name="respondent" maxLength={120} /></label>
      </Form></div>
    </main>
  );
}
