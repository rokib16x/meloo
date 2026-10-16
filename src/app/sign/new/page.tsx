import { listDocuments } from "@modules/documents/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { createSignRequestAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewSignRequest({ searchParams }: { searchParams: Promise<{ doc?: string }> }) {
  const { doc } = await searchParams;
  const s = await requireSession();
  const t = await getT();
  const { rows } = await orNotFound(listDocuments(s, { pageSize: 200 }));
  const docs = rows.filter((d) => d.file_id);
  return (
    <main style={{ maxWidth: 640 }}>
      <ControlPanel crumbs={[{ label: t("Signature requests"), href: "/sign" }, { label: t("New request") }]} />
      <p className="lead">{t("The newest file of the document is sent. Each person gets a private link to read it and sign.")}</p>
      <div className="card"><Form action={createSignRequestAction} submit={t("Send for signing")}>
        <label>{t("Document")}<select name="documentId" defaultValue={doc ?? ""}>{docs.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.file_name})</option>)}</select></label>
        <label>{t("Title")}<input name="title" required maxLength={160} /></label>
        <label>{t("Message to the signers")}<textarea name="message" rows={3} maxLength={2000} /></label>
        <fieldset><legend>{t("Who signs")}</legend>
          {[0, 1, 2].map((i) => <div className="inline-row" key={i}><input name="signerName" placeholder={t("Name")} aria-label={t("Name")} maxLength={120} /><input name="signerEmail" type="email" placeholder={t("Email")} aria-label={t("Email")} maxLength={200} /></div>)}
        </fieldset>
      </Form></div>
      {docs.length === 0 && <p className="muted">{t("No document has a file yet. Add one in Documents first.")}</p>}
    </main>
  );
}
