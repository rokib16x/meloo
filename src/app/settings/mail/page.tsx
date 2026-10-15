import Link from "next/link";
import { requireGroup } from "@/platform/auth/next";
import { listTemplateTexts } from "@/platform/mail/templates";
import { Form } from "../../ui/form";
import { resetTemplateAction, saveTemplateAction } from "../actions";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";

export default async function MailTemplates() {
  const t = await getT();
  const s = await requireGroup("base.security_admin");
  const list = await listTemplateTexts({ tenantId: s.tenantId, userId: s.userId });
  return (
    <main style={{ maxWidth: 720 }}>
      <p><Link href="/settings">← {t("Settings")}</Link></p>
      <h1>{t("Wording of emails")}</h1>
      <p className="lead">{t("The messages Meloo sends by itself. Change the words; the placeholders in curly brackets are filled in when each message is sent.")}</p>
      {list.map((m) => (
        <div className="card" key={m.key} style={{ marginBottom: 16 }}>
          <h3>{t(m.def.label)} {m.custom && <span className="badge info">{t("changed")}</span>}</h3>
          <p className="muted">{t(m.def.about)} {t("You can use {vars}.", { vars: m.def.vars.map((v) => `{${v}}`).join(", ") })}</p>
          <Form action={saveTemplateAction} submit={t("Save")}>
            <input type="hidden" name="key" value={m.key} />
            <label>{t("Subject")}<input name="subject" defaultValue={m.subject} required /></label>
            <label>{t("Message")}<textarea name="body" rows={9} defaultValue={m.body} required /></label>
          </Form>
          {m.custom && <form action={resetTemplateAction} style={{ marginTop: 8 }}><input type="hidden" name="key" value={m.key} /><button className="btn ghost" type="submit">{t("Go back to the original wording")}</button></form>}
        </div>
      ))}
    </main>
  );
}
