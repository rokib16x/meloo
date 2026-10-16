import { notFound } from "next/navigation";
import { getDocument, listFolders } from "@modules/documents/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { Chatter } from "../../ui/kit/chatter";
import { Attachments } from "../../ui/attachments";
import { DocForm } from "../doc-form";
import { deleteDocumentAction, restoreDocumentAction, saveDocumentAction, trashDocumentAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const d = await getDocument(s, id).catch(() => notFound());
  const [folders, canWrite, canDelete] = await Promise.all([listFolders(s), userCan(s, "documents.document", "write"), userCan(s, "documents.document", "delete")]);
  const idField = <input type="hidden" name="id" value={d.id} />;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Documents"), href: "/documents" }, { label: d.name }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canWrite && !d.trashed_at && <Form action={trashDocumentAction} submit={t("Move to trash")} className="">{idField}</Form>}
          {canWrite && d.trashed_at && <Form action={restoreDocumentAction} submit={t("Restore")} className="">{idField}</Form>}
          {canDelete && d.trashed_at && <Form action={deleteDocumentAction} submit={t("Delete for good")} className="">{idField}</Form>}
        </div></div>
      </ControlPanel>
      {d.trashed_at && <p><span className="badge bad">{t("In the trash")}</span></p>}
      <div className="rec">
        <div>
          {canWrite && !d.trashed_at ? <div className="card"><DocForm action={saveDocumentAction} doc={d} folders={folders} submit={t("Save")} /></div> : <p className="muted">{d.description}</p>}
          <Attachments session={s} entity="documents.document" recordId={id} title="Files (newest first)" />
        </div>
        <Chatter session={s} entity="documents.document" recordId={id} />
      </div>
    </main>
  );
}
