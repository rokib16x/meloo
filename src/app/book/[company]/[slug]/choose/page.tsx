import { redirect } from "next/navigation";
import { getT } from "@/i18n/server";
import { Form } from "../../../../ui/form";
import { loadType } from "../load";
import { bookAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function ChoosePage({ params, searchParams }: { params: Promise<{ company: string; slug: string }>; searchParams: Promise<{ at?: string }> }) {
  const { company, slug } = await params;
  const { at } = await searchParams;
  const { type } = await loadType(company, slug);
  const t = await getT();
  if (!at || Number.isNaN(Date.parse(at))) redirect(`/book/${company}/${slug}`);
  const when = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: type.timezone }).format(new Date(at));
  return (
    <main style={{ maxWidth: 520 }}>
      <h1>{type.name}</h1>
      <p className="lead">{when} ({type.timezone})</p>
      <div className="card"><Form action={bookAction} submit={t("Book this time")}>
        <input type="hidden" name="company" value={company} /><input type="hidden" name="slug" value={slug} /><input type="hidden" name="startsAt" value={at} />
        <label>{t("Your name")}<input name="name" required maxLength={120} autoComplete="name" /></label>
        <label>{t("Email")}<input name="email" type="email" required maxLength={200} autoComplete="email" /></label>
        <label>{t("Phone (optional)")}<input name="phone" maxLength={40} autoComplete="tel" /></label>
        <label>{t("Anything we should know? (optional)")}<textarea name="note" rows={3} maxLength={1000} /></label>
        <div aria-hidden="true" style={{ position: "absolute", left: "-9999px" }}><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
      </Form></div>
      <p><a href={`/book/${company}/${slug}`}>{t("Choose another time")}</a></p>
    </main>
  );
}
