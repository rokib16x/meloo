import { notFound } from "next/navigation";
import { getDocument, listFolders } from "@modules/documents/service";
import { listShares } from "@modules/documents/share";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { Form } from "../../ui/form";
import { userCan } from "../../ui/can";
import { ControlPanel } from "../../ui/kit/control-panel";
import { Chatter } from "../../ui/kit/chatter";
import { Attachments } from "../../ui/attachments";
import { DocForm } from "../doc-form";
import { deleteDocumentAction, restoreDocumentAction, revokeShareAction, saveDocumentAction, shareDocumentAction, trashDocumentAction } from "../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await getT();
  const d = await getDocument(s, id).catch(() => notFound());
  const [folders, canWrite, canDelete, canShare] = await Promise.all([listFolders(s), userCan(s, "documents.document", "write"), userCan(s, "documents.document", "delete"), userCan(s, "documents.document", "share")]);
  const shares = canShare ? await listShares(s, id) : [];
  const idField = <input type="hidden" name="id" value={d.id} />;
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Documents"), href: "/documents" }, { label: d.name }]}>
        <div className="rec-head no-print"><div className="toolbar">
          {canWrite && !d.trashed_at && <Form action={trashDocumentAction} submit={t("Move to trash")} className="">{idField}</Form>}
          {canWrite && d.trashed_at && <Form action={restoreDocumentAction} submit={t("Restore")} className="" tone="ghost">{idField}</Form>}
          {canDelete && d.trashed_at && <RowMenu><Form action={deleteDocumentAction} submit={t("Delete for good")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}>{idField}</Form></RowMenu>}
        </div></div>
      </ControlPanel>
      {d.trashed_at && <p><span className="badge bad">{t("In the trash")}</span></p>}
      <div className="rec">
        <div>
          {canWrite && !d.trashed_at ? <div className="card"><DocForm action={saveDocumentAction} doc={d} folders={folders} submit={t("Save")} /></div> : <p className="muted">{d.description}</p>}
          {canShare && !d.trashed_at && (
            <>
              <h2>{t("Share with people outside")}</h2>
              <p className="muted">{t("Anyone with the link can download the newest file, without signing in, until it expires or you switch it off.")}</p>
              <div className="card"><Form action={shareDocumentAction} submit={t("Make a link")}>{idField}
                <label>{t("Valid for (days)")}<input name="days" type="number" min={1} max={90} defaultValue={7} required /></label>
                <label>{t("Stop after this many downloads (empty for no limit)")}<input name="maxDownloads" type="number" min={1} /></label>
              </Form></div>
              {shares.length > 0 && (
                <div className="scroll"><table className="data">
                  <thead><tr><th>{t("Made")}</th><th>{t("By")}</th><th>{t("Expires")}</th><th style={{ textAlign: "right" }}>{t("Downloads")}</th><th>{t("Status")}</th><th /></tr></thead>
                  <tbody>{shares.map((x) => (
                    <tr key={x.id}><td>{x.created_at.slice(0, 16)}</td><td>{x.created_by_name}</td><td>{x.expires_at.slice(0, 16)}</td><td className="num" style={{ textAlign: "right" }}>{x.downloads}{x.max_downloads ? ` / ${x.max_downloads}` : ""}</td>
                      <td>{x.live ? <span className="badge ok">{t("Active")}</span> : <span className="badge bad">{x.revoked_at ? t("Switched off") : t("Ended")}</span>}</td>
                      <td>{x.live && <Form action={revokeShareAction} submit={t("Switch off")} className=""><input type="hidden" name="shareId" value={x.id} /></Form>}</td></tr>
                  ))}</tbody>
                </table></div>
              )}
            </>
          )}
          <Attachments session={s} entity="documents.document" recordId={id} title="Files (newest first)" />
        </div>
        <Chatter session={s} entity="documents.document" recordId={id} />
      </div>
    </main>
  );
}
