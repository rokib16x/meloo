import { getTrashDays, listFolders } from "@modules/documents/service";
import { requireSession } from "@/platform/auth/next";
import { getT } from "@/i18n/server";
import { orNotFound, userCan } from "../../ui/can";
import { Form } from "../../ui/form";
import { ControlPanel } from "../../ui/kit/control-panel";
import { deleteFolderAction, saveFolderAction, setTrashDaysAction } from "../actions";
import { AddDialog, RowMenu } from "@/app/ui/kit/dialogs";

export const dynamic = "force-dynamic";

export default async function DocumentsSetup() {
  const s = await requireSession();
  const t = await getT();
  const [folders, days, canEdit] = await orNotFound(Promise.all([listFolders(s), getTrashDays(s), userCan(s, "documents.folder", "write")]));
  return (
    <main>
      <ControlPanel crumbs={[{ label: t("Documents"), href: "/documents" }, { label: t("Setup") }]} />
      <h2>{t("Folders")}</h2>
      <ul className="plain">{folders.map((f) => (
        <li key={f.id}>{canEdit ? <Form action={saveFolderAction} submit={t("Save")} className="inline-row"><input type="hidden" name="id" value={f.id} /><input name="name" defaultValue={f.name} required />
          <select name="parentId" defaultValue={f.parent_id ?? ""}><option value="">{t("Top level")}</option>{folders.filter((x) => x.id !== f.id).map((x) => <option key={x.id} value={x.id}>{x.path}</option>)}</select></Form> : f.path}
          {canEdit && <RowMenu><Form action={deleteFolderAction} submit={t("Delete")} className="danger" tone="ghost" confirm={t("Delete this? This can't be undone.")}><input type="hidden" name="id" value={f.id} /></Form></RowMenu>}</li>
      ))}</ul>
      {canEdit && <AddDialog title={t("Add a folder")} trigger={t("New")} where="top"><Form action={saveFolderAction} submit={t("Add a folder")}><label>{t("Name")}<input name="name" required /></label>
        <label>{t("Inside")}<select name="parentId"><option value="">{t("Top level")}</option>{folders.map((x) => <option key={x.id} value={x.id}>{x.path}</option>)}</select></label></Form></AddDialog>}
      <h2>{t("Trash")}</h2>
      {canEdit ? <div className="card"><Form action={setTrashDaysAction} submit={t("Save")}><label>{t("Delete trashed documents after (days)")}<input name="days" type="number" min={1} max={3650} defaultValue={days} /></label></Form></div> : <p>{t("Delete trashed documents after (days)")}: {days}</p>}
    </main>
  );
}
