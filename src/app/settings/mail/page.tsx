import Link from "next/link";
import { requireGroup } from "@/platform/auth/next";
import { listTemplateTexts } from "@/platform/mail/templates";
import { Form } from "../../ui/form";
import { resetTemplateAction, saveTemplateAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function MailTemplates() {
  const s = await requireGroup("base.security_admin");
  const list = await listTemplateTexts({ tenantId: s.tenantId, userId: s.userId });
  return (
    <main style={{ maxWidth: 720 }}>
      <p><Link href="/settings">← Settings</Link></p>
      <h1>Wording of emails</h1>
      <p className="lead">The messages Meloo sends by itself. Change the words; the {"{placeholders}"} are filled in when each message is sent.</p>
      {list.map((t) => (
        <div className="card" key={t.key} style={{ marginBottom: 16 }}>
          <h3>{t.def.label} {t.custom && <span className="badge info">changed</span>}</h3>
          <p className="muted">{t.def.about} You can use {t.def.vars.map((v) => `{${v}}`).join(", ")}.</p>
          <Form action={saveTemplateAction} submit="Save">
            <input type="hidden" name="key" value={t.key} />
            <label>Subject<input name="subject" defaultValue={t.subject} required /></label>
            <label>Message<textarea name="body" rows={9} defaultValue={t.body} required /></label>
          </Form>
          {t.custom && <form action={resetTemplateAction} style={{ marginTop: 8 }}><input type="hidden" name="key" value={t.key} /><button className="btn ghost" type="submit">Go back to the original wording</button></form>}
        </div>
      ))}
    </main>
  );
}
