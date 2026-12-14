import Link from "next/link";
import { getTrashDays, listDocuments } from "@modules/documents/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { when } from "../../ui/time";
import { deleteDocumentAction, restoreDocumentAction } from "../actions";
import { RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function TrashPage() {
  const s = await requireSession();
  const t = await getT();
  const [list, days, canWrite, canDelete] = await orNotFound(Promise.all([listDocuments(s, { trashed: true, pageSize: 200 }), getTrashDays(s), userCan(s, "documents.document", "write"), userCan(s, "documents.document", "delete")]));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Documents"), href: "/documents" }, { label: t("Trash") }]} />
      <p className="muted">{t("Documents in the trash are deleted for good after {days} days.", { days })}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>{t("Name")}</th><th>{t("Trashed")}</th><th /></tr></thead>
        <tbody>
          {list.rows.map((d) => (
            <tr key={d.id}><td><Link href={`/documents/${d.id}`}>{d.name}</Link></td><td>{d.trashed_at ? when(d.trashed_at) : ""}</td>
              <td>{canWrite && <Form action={restoreDocumentAction} submit={t("Restore")} className="" tone="ghost"><input type="hidden" name="id" value={d.id} /></Form>}{canDelete && <RowMenu><Form action={deleteDocumentAction} submit={t("Delete for good")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={d.id} /></Form></RowMenu>}</td></tr>
          ))}
          {list.rows.length === 0 && <tr><td colSpan={3} className="muted">{t("The trash is empty.")}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
