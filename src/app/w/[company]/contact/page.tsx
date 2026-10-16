import { getT } from "@/i18n/server";
import { Form } from "../../../ui/form";
import { loadSite } from "../site";
import { contactAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function ContactPage({ params }: { params: Promise<{ company: string }> }) {
  const { company } = await params;
  await loadSite(company);
  const t = await getT();
  return (
    <main style={{ maxWidth: 560 }}>
      <h1>{t("Contact us")}</h1>
      <div className="card"><Form action={contactAction} submit={t("Send")}>
        <input type="hidden" name="company" value={company} />
        <label>{t("Your name")}<input name="name" required maxLength={120} /></label>
        <label>{t("Email")}<input name="email" type="email" required maxLength={200} /></label>
        <label>{t("Message")}<textarea name="message" rows={5} required maxLength={4000} /></label>
        <div aria-hidden="true" style={{ position: "absolute", left: "-9999px" }}><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
      </Form></div>
    </main>
  );
}
