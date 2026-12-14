import { redirect } from "next/navigation";
import { getT } from "@/i18n/server";
import { Form } from "../../../../ui/form";
import { loadType } from "../load";
import { bookAction } from "./actions";

export const dynamic = "force-dynamic";

/** The visitor's details and the kind's questions for the time they picked. */
export default async function ChoosePage({ params, searchParams }: { params: Promise<{ company: string; slug: string }>; searchParams: Promise<{ at?: string; with?: string }> }) {
  const { company, slug } = await params;
  const { at, with: withId } = await searchParams;
  const { type } = await loadType(company, slug);
  const t = await getT();
  if (!at || Number.isNaN(Date.parse(at))) redirect(`/book/${company}/${slug}`);
  const person = type.assign === "visitor" ? type.staff.find((p) => p.id === withId) : undefined;
  const when = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: type.timezone }).format(new Date(at));
  return (
    <main style={{ maxWidth: 520 }}>
      <h1>{type.name}</h1>
      <p className="lead">{when} ({type.timezone}){person ? ` · ${person.name}` : ""}</p>
      <div className="card"><Form action={bookAction} submit={t("Book this time")}>
        <input type="hidden" name="company" value={company} /><input type="hidden" name="slug" value={slug} /><input type="hidden" name="startsAt" value={at} />
        {person && <input type="hidden" name="staffId" value={person.id} />}
        <label>{t("Your name")}<input name="name" required maxLength={120} autoComplete="name" /></label>
        <label>{t("Email")}<input name="email" type="email" required maxLength={200} autoComplete="email" /></label>
        <label>{t("Phone (optional)")}<input name="phone" maxLength={40} autoComplete="tel" /></label>
        {type.questions.map((q) => {
          const name = `q-${q.id}`;
          const label = <>{q.label}{q.required ? " *" : ""}</>;
          if (q.kind === "text") return <label key={q.id}>{label}<textarea name={name} rows={3} maxLength={2000} required={q.required} /></label>;
          if (q.kind === "select") return <label key={q.id}>{label}<select name={name} required={q.required} defaultValue=""><option value="" disabled={q.required}>{t("Choose…")}</option>{q.options.map((o) => <option key={o}>{o}</option>)}</select></label>;
          if (q.kind === "radio" || q.kind === "checkbox") {
            return (
              <fieldset key={q.id}><legend>{label}</legend>
                {q.options.map((o) => <label key={o} className="inline"><input type={q.kind} name={name} value={o} required={q.kind === "radio" && q.required} /> {o}</label>)}
              </fieldset>
            );
          }
          return <label key={q.id}>{label}<input name={name} type={q.kind === "phone" ? "tel" : "text"} maxLength={200} required={q.required} autoComplete={q.kind === "phone" ? "tel" : "off"} /></label>;
        })}
        <label>{t("Anything we should know? (optional)")}<textarea name="note" rows={3} maxLength={1000} /></label>
        <div aria-hidden="true" style={{ position: "absolute", left: "-9999px" }}><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
      </Form></div>
      <p><a href={`/book/${company}/${slug}${person ? `?with=${person.id}` : ""}`}>{t("Choose another time")}</a></p>
    </main>
  );
}
