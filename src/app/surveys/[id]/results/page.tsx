import { notFound } from "next/navigation";
import { getSurvey, surveyResults } from "@modules/surveys/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { ControlPanel } from "../../../ui/kit/control-panel";

export const dynamic = "force-dynamic";

export default async function ResultsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const sv = await getSurvey(s, id).catch(() => notFound());
  const { responses, results } = await surveyResults(s, id);
  return (
    <main style={{ maxWidth: 820 }}>
      <ControlPanel crumbs={[{ label: t("Surveys"), href: "/surveys" }, { label: sv.title, href: `/surveys/${id}` }, { label: t("Results") }]} />
      <p className="lead">{t("{n} answers", { n: responses })}</p>
      {results.map((r) => {
        const max = Math.max(...r.counts.map((c) => c.count), 1);
        return (
          <section className="card" key={r.question.id}>
            <h3>{r.question.seq}. {r.question.text}</h3>
            <p className="muted">{t("{n} of {total} answered", { n: r.answered, total: responses })}{r.average ? ` · ${t("average {a}", { a: r.average })}` : ""}</p>
            {r.counts.length > 0 && (
              <div className="bars">{r.counts.map((c) => <div className="brow" key={c.label}><span style={{ minWidth: 120 }}>{c.label}</span><span className="bar" style={{ width: `${(c.count / max) * 60}%` }} /><span className="num">{c.count}</span></div>)}</div>
            )}
            {r.texts.length > 0 && <ul className="plain">{r.texts.map((x, i) => <li key={i}>{x.value} <span className="muted">{x.respondent ? `· ${x.respondent}` : ""}</span></li>)}</ul>}
          </section>
        );
      })}
      {results.length === 0 && <p className="muted">{t("No questions yet.")}</p>}
    </main>
  );
}
